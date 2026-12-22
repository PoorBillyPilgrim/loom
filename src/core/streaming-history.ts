import { type } from "arktype";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { fillPlays } from "@/core/match-streaming-history";
import { isOwner } from "@/core/owner";
import { chunks } from "@/db/chunks";

export type StreamingHistoryFile = { name: string; text: string };

export type PlayKind = "listen" | "skip";

export type PlayRow = {
  kind: PlayKind;
  listenedAt: Date;
  trackName: string;
  artistName: string;
  albumName: string | null;
  spotifyTrackUri: string;
  msPlayed: number;
  reasonStart: string | null;
  reasonEnd: string | null;
  shuffle: boolean | null;
  skipped: boolean | null;
  offline: boolean | null;
  platform: string | null;
  connCountry: string | null;
};

export type StreamingHistoryRead =
  | {
      ok: true;
      plays: PlayRow[];
      period: { start: Date; end: Date } | null;
    }
  | {
      ok: false;
      file: string;
      reason: "not_streaming_history" | "basic_history";
    };

// A Play under 30 seconds is a Skip
const LISTEN_MIN_MS = 30_000;

// Only the fields Loom keeps or filters on. IP addresses, user agents and usernames are never read
const streamingHistoryRows = type({
  ts: "string",
  ms_played: "number",
  spotify_track_uri: "string | null",
  "master_metadata_track_name?": "string | null",
  "master_metadata_album_artist_name?": "string | null",
  "master_metadata_album_album_name?": "string | null",
  "reason_start?": "string | null",
  "reason_end?": "string | null",
  "shuffle?": "boolean | null",
  "skipped?": "boolean | null",
  "offline?": "boolean | null",
  "platform?": "string | null",
  "conn_country?": "string | null",
  "incognito_mode?": "boolean | null",
}).array();

type StreamingHistoryRow = (typeof streamingHistoryRows.infer)[number];

// The basic account-data file, e.g. StreamingHistory_music_0.json, which has no Skips or play reasons
const basicHistoryRows = type({ endTime: "string", msPlayed: "number" })
  .array()
  .atLeastLength(1);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Music rows only: no podcasts, audiobooks, videos or private-session plays */
function toPlay(row: StreamingHistoryRow): PlayRow | null {
  const trackName = row.master_metadata_track_name;
  const artistName = row.master_metadata_album_artist_name;
  if (!row.spotify_track_uri || !trackName || !artistName) return null;
  if (row.incognito_mode) return null;

  return {
    kind: row.ms_played >= LISTEN_MIN_MS ? "listen" : "skip",
    // ts is when playback stopped
    listenedAt: new Date(Date.parse(row.ts) - row.ms_played),
    trackName,
    artistName,
    albumName: row.master_metadata_album_album_name ?? null,
    spotifyTrackUri: row.spotify_track_uri,
    msPlayed: row.ms_played,
    reasonStart: row.reason_start ?? null,
    reasonEnd: row.reason_end ?? null,
    shuffle: row.shuffle ?? null,
    skipped: row.skipped ?? null,
    offline: row.offline ?? null,
    platform: row.platform ?? null,
    connCountry: row.conn_country ?? null,
  };
}

/** Reads every file before keeping anything, so one bad file refuses the whole upload */
export function readStreamingHistory(
  files: StreamingHistoryFile[],
): StreamingHistoryRead {
  const plays: PlayRow[] = [];
  let start = Infinity;
  let end = -Infinity;

  for (const file of files) {
    const json = parseJson(file.text);
    const rows = streamingHistoryRows(json);
    if (
      rows instanceof type.errors ||
      rows.some(row => Number.isNaN(Date.parse(row.ts)))
    ) {
      const isBasic = !(basicHistoryRows(json) instanceof type.errors);
      return {
        ok: false,
        file: file.name,
        reason: isBasic ? "basic_history" : "not_streaming_history",
      };
    }

    for (const row of rows) {
      const play = toPlay(row);
      if (!play) continue;
      plays.push(play);
      start = Math.min(start, play.listenedAt.getTime());
      end = Math.max(end, Date.parse(row.ts));
    }
  }

  return {
    ok: true,
    plays,
    period: plays.length
      ? { start: new Date(start), end: new Date(end) }
      : null,
  };
}

export type StreamingHistoryImport =
  | {
      ok: true;
      listensAdded: number;
      skipsAdded: number;
      alreadyInLoom: number;
      first: Date | null;
      last: Date | null;
    }
  | Extract<StreamingHistoryRead, { ok: false }>;

// Each chunk is bound as one JSON string, since D1 allows only 100 bound parameters per statement
const PLAYS_PER_INSERT = 1000;

/** Skips a Play Loom already has, e.g. from an earlier upload of the same files */
function insertPlays(ctx: LoomContext, rows: PlayRow[]) {
  const json = JSON.stringify(
    rows.map(row => ({ ...row, listenedAt: row.listenedAt.getTime() })),
  );
  return ctx.env.DB.prepare(
    `INSERT INTO plays (
      listener_id, kind, source, listened_at, track_name, artist_name,
      album_name, spotify_track_uri, ms_played, reason_start, reason_end,
      shuffle, skipped, offline, platform, conn_country
    )
    SELECT
      ?1, value ->> 'kind', 'streaming_history',
      value ->> 'listenedAt', value ->> 'trackName', value ->> 'artistName',
      value ->> 'albumName', value ->> 'spotifyTrackUri',
      value ->> 'msPlayed', value ->> 'reasonStart', value ->> 'reasonEnd',
      value ->> 'shuffle', value ->> 'skipped', value ->> 'offline',
      value ->> 'platform', value ->> 'connCountry'
    FROM json_each(?2)
    WHERE true
    ON CONFLICT DO NOTHING`,
  ).bind(ctx.listenerId, json);
}

/** Streaming History is authoritative for its period, so ListenBrainz's copies of the same Spotify plays go (ADR 0011) */
function replaceListenBrainzCopies(
  ctx: LoomContext,
  period: { start: Date; end: Date },
) {
  return ctx.env.DB.prepare(
    `DELETE FROM plays
    WHERE listener_id = ?1
      AND source = 'listenbrainz'
      AND music_service = 'spotify.com'
      AND listened_at BETWEEN ?2 AND ?3`,
  ).bind(ctx.listenerId, period.start.getTime(), period.end.getTime());
}

// Joins the raw D1 batch, so the upload's Plays and their MBIDs are saved together
function fillPlaysStatement(ctx: LoomContext) {
  const { sql, params } = fillPlays(ctx).toSQL();
  return ctx.env.DB.prepare(sql).bind(...params);
}

function sum(numbers: number[]) {
  return numbers.reduce((total, n) => total + n, 0);
}

/** Only the Owner uploads Streaming History while Loom runs locally (ADR 0011) */
export async function importStreamingHistory(
  ctx: LoomContext,
  files: StreamingHistoryFile[],
): Promise<StreamingHistoryImport> {
  if (!(await isOwner(ctx))) throw new LoomError("not_owner");

  const read = readStreamingHistory(files);
  if (!read.ok) return read;
  const { plays: rows, period } = read;
  if (!period) {
    return {
      ok: true,
      listensAdded: 0,
      skipsAdded: 0,
      alreadyInLoom: 0,
      first: null,
      last: null,
    };
  }

  const listenInserts = chunks(
    rows.filter(row => row.kind === "listen"),
    PLAYS_PER_INSERT,
  ).map(chunk => insertPlays(ctx, chunk));
  const skipInserts = chunks(
    rows.filter(row => row.kind === "skip"),
    PLAYS_PER_INSERT,
  ).map(chunk => insertPlays(ctx, chunk));

  // Drizzle can't batch raw SQL on D1, so this goes to D1 directly. One batch, so a failed upload stores nothing
  // Plays of names already looked up get their MBIDs now, since matching only starts when names are pending
  const [, ...inserted] = await ctx.env.DB.batch([
    replaceListenBrainzCopies(ctx, period),
    ...listenInserts,
    ...skipInserts,
    fillPlaysStatement(ctx),
  ]);
  const added = inserted
    .slice(0, listenInserts.length + skipInserts.length)
    .map(result => result.meta.changes);
  const listensAdded = sum(added.slice(0, listenInserts.length));
  const skipsAdded = sum(added.slice(listenInserts.length));
  const last = rows.reduce(
    (latest, row) => Math.max(latest, row.listenedAt.getTime()),
    -Infinity,
  );

  return {
    ok: true,
    listensAdded,
    skipsAdded,
    alreadyInLoom: rows.length - listensAdded - skipsAdded,
    first: period.start,
    last: new Date(last),
  };
}
