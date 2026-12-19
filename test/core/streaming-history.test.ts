import { describe, expect, it } from "vitest";
import {
  readStreamingHistory,
  type PlayRow,
  type StreamingHistoryFile,
} from "@/core/streaming-history";
import basicHistory from "../fixtures/streaming-history/StreamingHistory_music_0.json?raw";
import audio2014 from "../fixtures/streaming-history/Streaming_History_Audio_2014-2016.json?raw";
import audio2023 from "../fixtures/streaming-history/Streaming_History_Audio_2023.json?raw";
import video2023 from "../fixtures/streaming-history/Streaming_History_Video_2023.json?raw";

const AUDIO_2023: StreamingHistoryFile = {
  name: "Streaming_History_Audio_2023.json",
  text: audio2023,
};
const AUDIO_2014: StreamingHistoryFile = {
  name: "Streaming_History_Audio_2014-2016.json",
  text: audio2014,
};
const VIDEO_2023: StreamingHistoryFile = {
  name: "Streaming_History_Video_2023.json",
  text: video2023,
};
const BASIC_HISTORY: StreamingHistoryFile = {
  name: "StreamingHistory_music_0.json",
  text: basicHistory,
};

// The music rows of Streaming_History_Audio_2023.json that Loom keeps
const LANTERNS: PlayRow = {
  kind: "listen",
  listenedAt: new Date("2023-03-01T10:00:00Z"),
  trackName: "Lanterns",
  artistName: "Pale Harbor",
  albumName: "Low Tide",
  spotifyTrackUri: "spotify:track:1a2b3c4d5e6f7g8h9i0jKl",
  msPlayed: 200000,
  reasonStart: "clickrow",
  reasonEnd: "trackdone",
  shuffle: true,
  skipped: false,
  offline: false,
  platform: "ios",
  connCountry: "US",
};
const UNDERTOW: PlayRow = {
  kind: "listen",
  listenedAt: new Date("2023-03-01T10:03:20Z"),
  trackName: "Undertow",
  artistName: "Pale Harbor",
  albumName: "Low Tide",
  spotifyTrackUri: "spotify:track:2b3c4d5e6f7g8h9i0jKl1a",
  msPlayed: 30000,
  reasonStart: "trackdone",
  reasonEnd: "fwdbtn",
  shuffle: true,
  skipped: true,
  offline: false,
  platform: "ios",
  connCountry: "US",
};
const GLASSHOUSE: PlayRow = {
  kind: "skip",
  listenedAt: new Date("2023-03-01T10:03:50.001Z"),
  trackName: "Glasshouse",
  artistName: "Pale Harbor",
  albumName: null,
  spotifyTrackUri: "spotify:track:3c4d5e6f7g8h9i0jKl1a2b",
  msPlayed: 29999,
  reasonStart: "fwdbtn",
  reasonEnd: "fwdbtn",
  shuffle: false,
  skipped: true,
  offline: true,
  platform: "android",
  connCountry: "GB",
};

function file(name: string, contents: unknown): StreamingHistoryFile {
  return { name, text: JSON.stringify(contents) };
}

/** A music row in the Extended streaming history shape, with only the fields a check needs */
function musicRow(overrides: Record<string, unknown> = {}) {
  return {
    ts: "2023-05-01T12:03:00Z",
    ms_played: 180000,
    master_metadata_track_name: "Lanterns",
    master_metadata_album_artist_name: "Pale Harbor",
    spotify_track_uri: "spotify:track:1a2b3c4d5e6f7g8h9i0jKl",
    ...overrides,
  };
}

describe("readStreamingHistory", () => {
  it("keeps each music row as a Play with its fields", () => {
    expect(readStreamingHistory([AUDIO_2023])).toEqual({
      ok: true,
      plays: [LANTERNS, UNDERTOW, GLASSHOUSE],
      period: {
        start: new Date("2023-03-01T10:00:00Z"),
        end: new Date("2023-03-01T10:04:20Z"),
      },
    });
  });

  it("takes listened-at as when playback started: ts minus ms_played", () => {
    const read = readStreamingHistory([
      file("history.json", [
        musicRow({ ts: "2023-05-01T12:03:00Z", ms_played: 180000 }),
      ]),
    ]);
    expect(read.ok && read.plays.map(play => play.listenedAt)).toEqual([
      new Date("2023-05-01T12:00:00Z"),
    ]);
  });

  it("makes 30 seconds or more a Listen and anything shorter a Skip, whatever Spotify's skipped says", () => {
    const read = readStreamingHistory([
      file("history.json", [
        musicRow({ ms_played: 30000, skipped: true }),
        musicRow({ ms_played: 29999, skipped: false }),
        musicRow({ ms_played: 0 }),
        musicRow({ ms_played: 3600000 }),
      ]),
    ]);
    expect(read.ok && read.plays.map(play => play.kind)).toEqual([
      "listen",
      "skip",
      "skip",
      "listen",
    ]);
  });

  it("leaves out podcast, audiobook, private-session and nameless rows", () => {
    const read = readStreamingHistory([
      file("history.json", [
        musicRow({ spotify_track_uri: null, episode_name: "Episode 12" }),
        musicRow({ spotify_track_uri: null, audiobook_title: "A Long Book" }),
        musicRow({ incognito_mode: true }),
        musicRow({ master_metadata_track_name: null }),
        musicRow({ master_metadata_album_artist_name: null }),
        musicRow({ master_metadata_track_name: "Kept" }),
      ]),
    ]);
    expect(read.ok && read.plays.map(play => play.trackName)).toEqual(["Kept"]);
  });

  it("keeps fields older files leave null", () => {
    const read = readStreamingHistory([AUDIO_2014]);
    expect(read.ok && read.plays).toEqual([
      {
        kind: "listen",
        listenedAt: new Date("2014-06-01T09:00:00Z"),
        trackName: "Morning Static",
        artistName: "The Quiet Vane",
        albumName: "Antenna",
        spotifyTrackUri: "spotify:track:9i0jKl1a2b3c4d5e6f7g8h",
        msPlayed: 240000,
        reasonStart: "unknown",
        reasonEnd: "trackdone",
        shuffle: false,
        skipped: null,
        offline: false,
        platform: "OS X 10.9.3 [x86 8]",
        connCountry: "CA",
      },
    ]);
  });

  it("never keeps IP addresses, user agents or usernames", () => {
    const read = readStreamingHistory([AUDIO_2023, AUDIO_2014]);
    const kept = JSON.stringify(read);
    for (const value of [
      "203.0.113.",
      "198.51.100.23",
      "Spotify/8.8.0",
      "fake-username",
    ]) {
      expect(kept).not.toContain(value);
    }
  });

  it("spans every file's kept rows: earliest start to latest ts", () => {
    // The incognito row (2014-01-01) and the podcast row (2023-03-02) fall outside the kept rows, so they don't widen it
    const read = readStreamingHistory([AUDIO_2023, AUDIO_2014]);
    expect(read.ok && read.period).toEqual({
      start: new Date("2014-06-01T09:00:00Z"),
      end: new Date("2023-03-01T10:04:20Z"),
    });
    expect(read.ok && read.plays).toHaveLength(4);
  });

  it("accepts a video file and keeps nothing from it", () => {
    expect(readStreamingHistory([VIDEO_2023, AUDIO_2014])).toMatchObject({
      ok: true,
      plays: [{ trackName: "Morning Static" }],
    });
  });

  it("accepts an empty file", () => {
    expect(readStreamingHistory([file("empty.json", [])])).toEqual({
      ok: true,
      plays: [],
      period: null,
    });
  });

  it("refuses the basic listening history", () => {
    expect(readStreamingHistory([AUDIO_2023, BASIC_HISTORY])).toEqual({
      ok: false,
      file: "StreamingHistory_music_0.json",
      reason: "basic_history",
    });
  });

  it.each([
    ["text that isn't JSON", { name: "notes.json", text: "hello" }],
    ["a JSON object", file("notes.json", { ts: "2023-05-01T12:03:00Z" })],
    ["an array of strings", file("notes.json", ["Lanterns"])],
    [
      "a row without ms_played",
      file("notes.json", [musicRow(), { ...musicRow(), ms_played: undefined }]),
    ],
    [
      "a row without a spotify_track_uri key",
      file("notes.json", [
        musicRow(),
        { ts: "2023-05-01T12:03:00Z", ms_played: 180000 },
      ]),
    ],
    [
      "a ts that isn't a date",
      file("notes.json", [musicRow({ ts: "yesterday" })]),
    ],
  ])("refuses %s, naming the file", (_case, badFile) => {
    expect(readStreamingHistory([AUDIO_2023, badFile])).toEqual({
      ok: false,
      file: "notes.json",
      reason: "not_streaming_history",
    });
  });
});
