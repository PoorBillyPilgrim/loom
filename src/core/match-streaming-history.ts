import {
  and,
  count,
  eq,
  gte,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  listenBrainzConnection,
  listenBrainzCredentials,
} from "@/core/connections";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { isOwner } from "@/core/owner";
import { chunks } from "@/db/chunks";
import { playLookups, plays } from "@/db/schema";
import { createPacer, type Clock } from "@/listenbrainz/client";
import {
  lookUpRecordings,
  MAX_LOOKUP_CHARACTERS,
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
// Enough to fill a lookup after setting aside names that are too long or tidy alike
const PENDING_PAIRS_PER_BATCH = 500;

// D1 allows 100 bound values per statement, and a lookup row has 8
const LOOKUPS_PER_INSERT = 12;

const lookupOfPlay = and(
  eq(playLookups.listenerId, plays.listenerId),
  eq(playLookups.artistName, plays.artistName),
  eq(playLookups.trackName, plays.trackName),
);

function streamingHistoryOf(ctx: LoomContext) {
  return and(
    eq(plays.listenerId, ctx.listenerId),
    eq(plays.source, "streaming_history"),
  );
}

/** Pairs ListenBrainz hasn't been asked about, or said no match to over 7 days ago */
function isPending(ctx: LoomContext) {
  return or(
    isNull(playLookups.status),
    and(
      eq(playLookups.status, "no_match"),
      lt(playLookups.lookedUpAt, retryBefore(ctx)),
    ),
  );
}

/** No match within the last 7 days, or never sent. An older no match is pending instead */
function isNotFound(ctx: LoomContext) {
  return or(
    eq(playLookups.status, "too_long"),
    and(
      eq(playLookups.status, "no_match"),
      gte(playLookups.lookedUpAt, retryBefore(ctx)),
    ),
  );
}

function countWhere(condition: SQL | undefined) {
  return count(sql`case when ${condition} then 1 end`);
}

// ListenBrainz counts characters, e.g. "😀" is 1, not 2
function isTooLong(pair: NamePair) {
  return (
    [...pair.artistName].length + [...pair.trackName].length >
    MAX_LOOKUP_CHARACTERS
  );
}

// How ListenBrainz spells Latin letters that have no accent to strip, e.g. "Røs" -> "ros"
const LATIN_LETTERS: Record<string, string> = {
  ø: "o",
  æ: "ae",
  œ: "oe",
  ß: "ss",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};

// ListenBrainz compares artist and track names joined, lowercased, without accents or punctuation, and keeps "_".
// Two that tidy alike collide in one lookup, and only the last gets the match.
// It also spells other scripts in Latin letters. Loom doesn't, so a missed collision there waits for the 7-day retry
function tidiedKey(pair: NamePair) {
  return (pair.artistName + pair.trackName)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[øæœßłđðþı]/gu, letter => LATIN_LETTERS[letter])
    .replace(/[^\p{L}\p{N}_]/gu, "");
}

function retryBefore(ctx: LoomContext) {
  return new Date(ctx.now.getTime() - NO_MATCH_RETRY_MS);
}

function pendingPairs(ctx: LoomContext): Promise<NamePair[]> {
  return ctx.db
    .selectDistinct({
      artistName: plays.artistName,
      trackName: plays.trackName,
    })
    .from(plays)
    .leftJoin(playLookups, lookupOfPlay)
    .where(and(streamingHistoryOf(ctx), isPending(ctx)))
    .orderBy(plays.artistName, plays.trackName)
    .limit(PENDING_PAIRS_PER_BATCH);
}

/** Copies matched MBIDs onto the Listener's Plays that don't have them yet */
export function fillPlays(ctx: LoomContext) {
  return ctx.db
    .update(plays)
    .set({
      artistMbids: sql`${playLookups.artistMbids}`,
      recordingMbid: sql`${playLookups.recordingMbid}`,
      releaseGroupMbid: sql`${playLookups.releaseGroupMbid}`,
    })
    .from(playLookups)
    .where(
      and(
        streamingHistoryOf(ctx),
        isNull(plays.recordingMbid),
        lookupOfPlay,
        eq(playLookups.status, "matched"),
      ),
    );
}

function excluded(column: { name: string }) {
  return sql`excluded.${sql.identifier(column.name)}`;
}

function upsertLookups(ctx: LoomContext, rows: LookupRow[]) {
  return ctx.db
    .insert(playLookups)
    .values(
      rows.map(row => ({
        ...row,
        listenerId: ctx.listenerId,
        lookedUpAt: ctx.now,
      })),
    )
    .onConflictDoUpdate({
      target: [
        playLookups.listenerId,
        playLookups.artistName,
        playLookups.trackName,
      ],
      set: {
        status: excluded(playLookups.status),
        artistMbids: excluded(playLookups.artistMbids),
        recordingMbid: excluded(playLookups.recordingMbid),
        releaseGroupMbid: excluded(playLookups.releaseGroupMbid),
        lookedUpAt: excluded(playLookups.lookedUpAt),
      },
    });
}

/** One D1 batch, so a lookup's answers and the Plays they fill are saved together */
async function saveLookups(ctx: LoomContext, rows: LookupRow[]) {
  const [first, ...rest] = chunks(rows, LOOKUPS_PER_INSERT).map(chunk =>
    upsertLookups(ctx, chunk),
  );
  if (first === undefined) return;
  await ctx.db.batch([first, ...rest, fillPlays(ctx)]);
}

const unmatchedRow =
  (status: LookupStatus) =>
  (pair: NamePair): LookupRow => ({
    ...pair,
    status,
    artistMbids: null,
    recordingMbid: null,
    releaseGroupMbid: null,
  });

/** Up to 50 artist and track names to send. Names that tidy alike are sent once, e.g. "Sigur Rós" and "sigur ros" */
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

  const [counts] = await ctx.db
    .select({
      plays: count(),
      matched: countWhere(eq(playLookups.status, "matched")),
      notFound: countWhere(isNotFound(ctx)),
      pending: countWhere(isPending(ctx)),
    })
    .from(plays)
    .leftJoin(playLookups, lookupOfPlay)
    .where(streamingHistoryOf(ctx));

  return {
    ...counts,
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

  const pacer = createPacer(clock);
  let lookups = 0;
  while (lookups < LOOKUPS_PER_STEP) {
    const pending = await pendingPairs(ctx);
    if (pending.length === 0) break;

    await saveLookups(
      ctx,
      pending.filter(isTooLong).map(unmatchedRow("too_long")),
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
      if (!match) return alike.map(unmatchedRow("no_match"));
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
