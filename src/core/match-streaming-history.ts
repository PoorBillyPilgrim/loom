import {
  listenBrainzConnection,
  listenBrainzCredentials,
} from "@/core/connections";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { isOwner } from "@/core/owner";
import { createPacer, type Clock } from "@/listenbrainz/client";
import {
  lookUpRecordings,
  MAX_LOOKUPS_PER_REQUEST,
  releaseGroups,
  type NamePair,
} from "@/listenbrainz/metadata";

/** Streaming History Plays, counted by what ListenBrainz's lookup said about their names */
export type MatchProgress = {
  plays: number;
  matched: number;
  notFound: number;
  pending: number;
  listenBrainzLinked: boolean;
};

type LookupStatus = "matched" | "no_match" | "too_long";

type LookupRow = NamePair & {
  status: LookupStatus;
  artistMbids: string[] | null;
  recordingMbid: string | null;
  releaseGroupMbid: string | null;
};

// About 10 seconds of requests, so the page can show progress between steps
const LOOKUPS_PER_STEP = 5;
// MusicBrainz may add a missing artist or track later
const NO_MATCH_RETRY_MS = 7 * 24 * 60 * 60 * 1000;
// ListenBrainz refuses the whole batch when artist and track names together are longer
const MAX_LOOKUP_CHARACTERS = 250;
// Enough to fill a lookup after setting aside names that are too long or tidy alike
const PENDING_PAIRS_PER_BATCH = 500;

/** Pairs ListenBrainz hasn't been asked about, or said no match to over 7 days ago */
const PENDING = `(l.status IS NULL OR (l.status = 'no_match' AND l.looked_up_at < ?2))`;

const PLAYS_WITH_LOOKUPS = `
  FROM plays p
  LEFT JOIN play_lookups l
    ON l.listener_id = p.listener_id
    AND l.artist_name = p.artist_name
    AND l.track_name = p.track_name
  WHERE p.listener_id = ?1 AND p.source = 'streaming_history'`;

// ListenBrainz counts characters the way Python does, not UTF-16 code units
function isTooLong(pair: NamePair) {
  return (
    [...pair.artistName].length + [...pair.trackName].length >
    MAX_LOOKUP_CHARACTERS
  );
}

// ListenBrainz compares names lowercased, without accents or punctuation, so two that tidy alike collide in one lookup
function tidiedKey(pair: NamePair) {
  return (pair.artistName + pair.trackName)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function retryBefore(ctx: LoomContext) {
  return ctx.now.getTime() - NO_MATCH_RETRY_MS;
}

async function pendingPairs(ctx: LoomContext): Promise<NamePair[]> {
  const { results } = await ctx.env.DB.prepare(
    `SELECT DISTINCT p.artist_name AS artistName, p.track_name AS trackName
    ${PLAYS_WITH_LOOKUPS} AND ${PENDING}
    ORDER BY p.artist_name, p.track_name
    LIMIT ?3`,
  )
    .bind(ctx.listenerId, retryBefore(ctx), PENDING_PAIRS_PER_BATCH)
    .all<NamePair>();
  return results;
}

/** Copies matched MBIDs onto the Listener's Plays that don't have them yet */
function fillPlays(ctx: LoomContext) {
  return ctx.env.DB.prepare(
    `UPDATE plays SET
      artist_mbids = l.artist_mbids,
      recording_mbid = l.recording_mbid,
      release_group_mbid = l.release_group_mbid
    FROM play_lookups l
    WHERE plays.listener_id = ?1
      AND plays.source = 'streaming_history'
      AND plays.recording_mbid IS NULL
      AND l.listener_id = plays.listener_id
      AND l.artist_name = plays.artist_name
      AND l.track_name = plays.track_name
      AND l.status = 'matched'`,
  ).bind(ctx.listenerId);
}

/** One D1 batch, so a lookup's answers and the Plays they fill are saved together */
async function saveLookups(ctx: LoomContext, rows: LookupRow[]) {
  if (rows.length === 0) return;
  // Bound as one JSON string, since D1 allows only 100 bound parameters per statement
  const upsert = ctx.env.DB.prepare(
    `INSERT INTO play_lookups (
      listener_id, artist_name, track_name, status, artist_mbids,
      recording_mbid, release_group_mbid, looked_up_at
    )
    SELECT
      ?1, value ->> 'artistName', value ->> 'trackName', value ->> 'status',
      value ->> 'artistMbids', value ->> 'recordingMbid',
      value ->> 'releaseGroupMbid', ?2
    FROM json_each(?3)
    WHERE true
    ON CONFLICT (listener_id, artist_name, track_name) DO UPDATE SET
      status = excluded.status,
      artist_mbids = excluded.artist_mbids,
      recording_mbid = excluded.recording_mbid,
      release_group_mbid = excluded.release_group_mbid,
      looked_up_at = excluded.looked_up_at`,
  ).bind(ctx.listenerId, ctx.now.getTime(), JSON.stringify(rows));
  await ctx.env.DB.batch([upsert, fillPlays(ctx)]);
}

const notLookedUp =
  (status: LookupStatus) =>
  (pair: NamePair): LookupRow => ({
    ...pair,
    status,
    artistMbids: null,
    recordingMbid: null,
    releaseGroupMbid: null,
  });

/** Up to 50 names to send, each standing for every pending pair that tidies alike */
function nextLookup(pairs: NamePair[]): Map<string, NamePair[]> {
  const lookup = new Map<string, NamePair[]>();
  for (const pair of pairs) {
    const key = tidiedKey(pair);
    const alike = lookup.get(key);
    if (alike) alike.push(pair);
    else if (lookup.size < MAX_LOOKUPS_PER_REQUEST) lookup.set(key, [pair]);
  }
  return lookup;
}

/** Only the Owner's Streaming History is matched while Loom runs locally (ADR 0011) */
export async function matchProgress(ctx: LoomContext): Promise<MatchProgress> {
  if (!(await isOwner(ctx))) throw new LoomError("not_owner");

  const counts = await ctx.env.DB.prepare(
    `SELECT
      count(*) AS plays,
      coalesce(sum(l.status = 'matched'), 0) AS matched,
      coalesce(sum(l.status IN ('no_match', 'too_long')), 0) AS notFound,
      coalesce(sum(${PENDING}), 0) AS pending
    ${PLAYS_WITH_LOOKUPS}`,
  )
    .bind(ctx.listenerId, retryBefore(ctx))
    .first<Omit<MatchProgress, "listenBrainzLinked">>();

  return {
    plays: counts?.plays ?? 0,
    matched: counts?.matched ?? 0,
    notFound: counts?.notFound ?? 0,
    pending: counts?.pending ?? 0,
    listenBrainzLinked: (await listenBrainzConnection(ctx)) !== null,
  };
}

/** One step of matching: a few lookups, then progress. The Upload page repeats it until nothing is pending */
export async function matchStreamingHistory(
  ctx: LoomContext,
  { clock }: { clock?: Clock } = {},
): Promise<MatchProgress> {
  if (!(await isOwner(ctx))) throw new LoomError("not_owner");
  const credentials = await listenBrainzCredentials(ctx);
  if (!credentials) throw new LoomError("listenbrainz_not_connected");

  // A new upload's Plays of names already looked up need no request
  await fillPlays(ctx).run();

  const pacer = createPacer(clock);
  let lookups = 0;
  while (lookups < LOOKUPS_PER_STEP) {
    const pending = await pendingPairs(ctx);
    if (pending.length === 0) break;

    await saveLookups(
      ctx,
      pending.filter(isTooLong).map(notLookedUp("too_long")),
    );
    const lookup = nextLookup(pending.filter(pair => !isTooLong(pair)));
    if (lookup.size === 0) continue;

    const sent = [...lookup.values()].map(([first]) => first);
    const matches = await lookUpRecordings(sent, credentials.token, pacer);
    lookups += 1;
    const recordingMbids = [
      ...new Set(matches.flatMap(match => match?.recordingMbid ?? [])),
    ];
    const groups = await releaseGroups(recordingMbids, pacer);

    const rows = [...lookup.values()].flatMap((alike, i): LookupRow[] => {
      const match = matches[i];
      if (!match) return alike.map(notLookedUp("no_match"));
      return alike.map(pair => ({
        ...pair,
        status: "matched",
        artistMbids: match.artistMbids,
        recordingMbid: match.recordingMbid,
        releaseGroupMbid: groups.get(match.recordingMbid) ?? null,
      }));
    });
    await saveLookups(ctx, rows);
  }

  return matchProgress(ctx);
}
