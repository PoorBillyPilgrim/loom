import { and, desc, eq, max } from "drizzle-orm";
import { listenBrainzCredentials, listenBrainzOf } from "@/core/connections";
import type { LoomContext } from "@/core/context";
import { connections, plays } from "@/db/schema";
import { type Clock, createPacer } from "@/listenbrainz/client";
import {
  type FetchedListen,
  fromSpotify,
  LISTENS_PER_PAGE,
  listensPage,
} from "@/listenbrainz/listens";
import { recordingDetails } from "@/listenbrainz/metadata";

export type ListensFetch =
  | { status: "not_connected" }
  // Fetched less than 15 minutes ago
  | { status: "recent" }
  | { status: "fetched"; added: number }
  // Stopped after maxPages full pages, with more to fetch
  | { status: "partial"; added: number };

const FETCH_AT_MOST_EVERY_MS = 15 * 60 * 1000;
const LOOK_BACK_S = 24 * 60 * 60;

async function fetchTimes(ctx: LoomContext) {
  const [connection] = await ctx.db
    .select({
      linkedAt: connections.linkedAt,
      listensFetchedAt: connections.listensFetchedAt,
    })
    .from(connections)
    .where(listenBrainzOf(ctx));
  return connection;
}

async function newestPlayAt(ctx: LoomContext): Promise<Date | null> {
  const [newest] = await ctx.db
    .select({ listenedAt: max(plays.listenedAt) })
    .from(plays)
    .where(eq(plays.listenerId, ctx.listenerId));
  return newest?.listenedAt ?? null;
}

async function lastStreamingHistoryPlay(ctx: LoomContext) {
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
  return last ?? null;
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
      artistNames: listen.artistNames && JSON.stringify(listen.artistNames),
    })),
  );
  const result = await ctx.env.DB.prepare(
    `INSERT INTO plays (
      listener_id, kind, source, music_service, listened_at, track_name,
      artist_name, album_name, artist_mbids, artist_names, recording_mbid,
      release_group_mbid
    )
    SELECT
      ?1, 'listen', 'listenbrainz', value ->> 'musicService',
      value ->> 'listenedAt', value ->> 'trackName', value ->> 'artistName',
      value ->> 'albumName', value ->> 'artistMbids', value ->> 'artistNames',
      value ->> 'recordingMbid', value ->> 'releaseGroupMbid'
    FROM json_each(?2)
    WHERE true
    ON CONFLICT DO NOTHING`,
  )
    .bind(ctx.listenerId, json)
    .run();
  return result.meta.changes;
}

/** Copies the Listener's new listens from ListenBrainz, looking back a day before Loom's newest Play */
export async function fetchNewListens(
  ctx: LoomContext,
  { clock, maxPages }: { clock?: Clock; maxPages?: number } = {},
): Promise<ListensFetch> {
  const credentials = await listenBrainzCredentials(ctx);
  if (!credentials) return { status: "not_connected" };
  const { linkedAt, listensFetchedAt } = await fetchTimes(ctx);
  if (
    listensFetchedAt &&
    ctx.now.getTime() - listensFetchedAt.getTime() < FETCH_AT_MOST_EVERY_MS
  ) {
    return { status: "recent" };
  }

  const newest = await newestPlayAt(ctx);
  const lastStreamed = await lastStreamingHistoryPlay(ctx);
  // Never before where a first fetch starts. Streaming History covers what's earlier, and without one, Listens start at linking (ADR 0012)
  // min_ts means strictly after, so one second earlier catches a Listen in the same second
  const earliest = lastStreamed
    ? seconds(lastStreamed.listenedAt) - 1
    : seconds(linkedAt);
  // ListenBrainz can get a listen after a newer one, e.g. a phone syncing offline plays, so look back a day
  // The monthly Catch-up gets anything later
  let minTs = newest
    ? Math.max(seconds(newest) - LOOK_BACK_S, earliest)
    : earliest;
  // When the Streaming History's last Play stopped
  const periodEnd =
    lastStreamed &&
    new Date(lastStreamed.listenedAt.getTime() + (lastStreamed.msPlayed ?? 0));
  const pacer = createPacer(clock);
  let added = 0;
  let pages = 0;

  for (;;) {
    const page = await listensPage(credentials, minTs, pacer);
    pages += 1;

    // ListenBrainz stamps Spotify plays when they stopped, so these repeat Streaming History (ADR 0011)
    const kept = page.filter(
      listen =>
        !(
          fromSpotify(listen) &&
          periodEnd !== null &&
          listen.listenedAt.getTime() <= periodEnd.getTime()
        ),
    );

    // ListenBrainz sometimes matches a listen without its release group
    const missingGroups = kept.flatMap(listen =>
      listen.recordingMbid && !listen.releaseGroupMbid
        ? [listen.recordingMbid]
        : [],
    );
    const details = await recordingDetails([...new Set(missingGroups)], pacer, {
      retry: false,
    });
    added += await insertListens(
      ctx,
      kept.map(listen => ({
        ...listen,
        releaseGroupMbid:
          listen.releaseGroupMbid ??
          (listen.recordingMbid &&
            details.get(listen.recordingMbid)?.releaseGroupMbid) ??
          null,
      })),
    );

    if (page.length < LISTENS_PER_PAGE) break;
    // Not counted as a fetch, so the next one carries on from the newest Play
    if (pages === maxPages) return { status: "partial", added };
    // A full page can end partway through a second, so the next one repeats it
    // Over 1,000 listens in one second would skip the rest. Fine for one Listener
    const pageNewest = Math.max(
      ...page.map(listen => seconds(listen.listenedAt)),
    );
    minTs = Math.max(pageNewest - 1, minTs + 1);
  }

  await ctx.db
    .update(connections)
    .set({ listensFetchedAt: ctx.now })
    .where(listenBrainzOf(ctx));
  return { status: "fetched", added };
}
