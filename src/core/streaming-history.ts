import { type } from "arktype";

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
