import { and, desc, eq, max } from "drizzle-orm";
import { decryptToken } from "@/auth/crypto";
import type { LoomContext } from "@/core/context";
import { connections, plays } from "@/db/schema";
import { type Clock, createPacer } from "@/listenbrainz/client";
import {
  type FetchedListen,
  LISTENS_PER_PAGE,
  listensPage,
} from "@/listenbrainz/listens";
import { releaseGroups } from "@/listenbrainz/metadata";

export type ListensFetch =
  | { status: "not_connected" }
  // Fetched less than 15 minutes ago
  | { status: "recent" }
  | { status: "fetched"; added: number };

const FETCH_AT_MOST_EVERY_MS = 15 * 60 * 1000;

async function listenBrainzConnectionRow(ctx: LoomContext) {
  const [connection] = await ctx.db
    .select({
      username: connections.externalAccountId,
      tokenEnc: connections.accessTokenEnc,
      linkedAt: connections.linkedAt,
      listensFetchedAt: connections.listensFetchedAt,
    })
    .from(connections)
    .where(
      and(
        eq(connections.listenerId, ctx.listenerId),
        eq(connections.kind, "listenbrainz"),
      ),
    );
  return connection;
}

async function newestPlayAt(ctx: LoomContext): Promise<Date | null> {
  const [newest] = await ctx.db
    .select({ listenedAt: max(plays.listenedAt) })
    .from(plays)
    .where(eq(plays.listenerId, ctx.listenerId));
  return newest?.listenedAt ?? null;
}

/** When the Streaming History's last Play stopped, in ms, or null without one */
async function streamingHistoryEnd(ctx: LoomContext): Promise<number | null> {
  const [last] = await ctx.db
    .select({ listenedAt: plays.listenedAt, msPlayed: plays.msPlayed })
    .from(plays)
    .where(
      and(
        eq(plays.listenerId, ctx.listenerId),
        eq(plays.source, "streaming_history"),
      ),
    )
    .orderBy(desc(plays.listenedAt))
    .limit(1);
  return last ? last.listenedAt.getTime() + (last.msPlayed ?? 0) : null;
}

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

/** Bound as one JSON string, since D1 allows only 100 bound parameters per statement */
async function insertListens(ctx: LoomContext, listens: FetchedListen[]) {
  if (listens.length === 0) return 0;
  const json = JSON.stringify(
    listens.map(listen => ({
      ...listen,
      listenedAt: listen.listenedAt.getTime(),
      artistMbids: listen.artistMbids && JSON.stringify(listen.artistMbids),
    })),
  );
  const result = await ctx.env.DB.prepare(
    `INSERT INTO plays (
      listener_id, kind, source, music_service, listened_at, track_name,
      artist_name, album_name, artist_mbids, recording_mbid, release_group_mbid
    )
    SELECT
      ?1, 'listen', 'listenbrainz', value ->> 'musicService',
      value ->> 'listenedAt', value ->> 'trackName', value ->> 'artistName',
      value ->> 'albumName', value ->> 'artistMbids', value ->> 'recordingMbid',
      value ->> 'releaseGroupMbid'
    FROM json_each(?2)
    WHERE true
    ON CONFLICT DO NOTHING`,
  )
    .bind(ctx.listenerId, json)
    .run();
  return result.meta.changes;
}

/** Copies the Listener's listens that are newer than Loom's newest Play from ListenBrainz */
export async function fetchNewListens(
  ctx: LoomContext,
  { clock }: { clock?: Clock } = {},
): Promise<ListensFetch> {
  const connection = await listenBrainzConnectionRow(ctx);
  if (!connection?.tokenEnc) return { status: "not_connected" };
  const { listensFetchedAt } = connection;
  if (
    listensFetchedAt &&
    ctx.now.getTime() - listensFetchedAt.getTime() < FETCH_AT_MOST_EVERY_MS
  ) {
    return { status: "recent" };
  }

  const token = await decryptToken(
    connection.tokenEnc,
    ctx.env.TOKEN_ENCRYPTION_KEY,
  );
  const newest = await newestPlayAt(ctx);
  // min_ts means strictly after, so one second earlier catches a Listen in the same second
  let minTs = newest ? seconds(newest) - 1 : seconds(connection.linkedAt);
  const periodEnd = await streamingHistoryEnd(ctx);
  const pacer = createPacer(clock);
  let added = 0;

  for (;;) {
    const page = await listensPage(connection.username, token, minTs, pacer);

    // Streaming History is authoritative for its period, and ListenBrainz stamps Spotify plays when they stopped (ADR 0011)
    const kept = page.filter(
      listen =>
        !(
          listen.musicService === "spotify.com" &&
          periodEnd !== null &&
          listen.listenedAt.getTime() <= periodEnd
        ),
    );

    // ListenBrainz sometimes matches a listen without its release group
    const missingGroups = kept.flatMap(listen =>
      listen.recordingMbid && !listen.releaseGroupMbid
        ? [listen.recordingMbid]
        : [],
    );
    const groups = await releaseGroups([...new Set(missingGroups)], pacer, {
      retry: false,
    });
    added += await insertListens(
      ctx,
      kept.map(listen => ({
        ...listen,
        releaseGroupMbid:
          listen.releaseGroupMbid ??
          (listen.recordingMbid && groups.get(listen.recordingMbid)) ??
          null,
      })),
    );

    if (page.length < LISTENS_PER_PAGE) break;
    // A full page can end partway through a second, so the next one repeats it
    const pageNewest = Math.max(
      ...page.map(listen => seconds(listen.listenedAt)),
    );
    minTs = Math.max(pageNewest - 1, minTs + 1);
  }

  await ctx.db
    .update(connections)
    .set({ listensFetchedAt: ctx.now })
    .where(
      and(
        eq(connections.listenerId, ctx.listenerId),
        eq(connections.kind, "listenbrainz"),
      ),
    );
  return { status: "fetched", added };
}
