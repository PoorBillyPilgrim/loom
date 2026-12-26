import { env } from "cloudflare:workers";
import { asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { LoomContext } from "@/core/context";
import {
  importStreamingHistory,
  type StreamingHistoryFile,
} from "@/core/streaming-history";
import { getDb } from "@/db/client";
import { listeners, plays } from "@/db/schema";
import { insertListener } from "../helpers/auth";
import {
  AUDIO_2014,
  AUDIO_2023,
  BASIC_HISTORY,
  VIDEO_2023,
} from "../helpers/streaming-history";

const NOW = new Date("2026-12-20T12:00:00Z");

// AUDIO_2014 and AUDIO_2023 together run from the first Play's start to the last row's ts
const PERIOD_START = new Date("2014-06-01T09:00:00Z");
const PERIOD_END = new Date("2023-03-01T10:04:20Z");

/** alice is the Owner */
function context(listenerId = "alice"): LoomContext {
  return {
    db: getDb(env),
    env: { ...env, OWNER_EMAIL: "alice@example.com" },
    listenerId,
    now: NOW,
  };
}

function playsOf(listenerId: string) {
  return getDb(env)
    .select()
    .from(plays)
    .where(eq(plays.listenerId, listenerId))
    .orderBy(asc(plays.listenedAt));
}

async function trackNamesOf(listenerId: string) {
  return (await playsOf(listenerId)).map(play => play.trackName);
}

/** A Listen as a ListenBrainz fetch (#28) will store it */
async function insertListenBrainzListen(
  listenerId: string,
  trackName: string,
  listenedAt: Date,
  musicService: string | null,
) {
  await getDb(env).insert(plays).values({
    listenerId,
    kind: "listen",
    source: "listenbrainz",
    musicService,
    listenedAt,
    trackName,
    artistName: "Somebody",
  });
}

/** Music rows a minute apart, Listens first, e.g. for uploads bigger than one insert */
function generatedHistory(counts: {
  listens: number;
  skips: number;
}): StreamingHistoryFile {
  const lengths = [
    ...Array<number>(counts.listens).fill(180000),
    ...Array<number>(counts.skips).fill(10000),
  ];
  const rows = lengths.map((msPlayed, i) => ({
    ts: new Date(Date.UTC(2020, 0, 1) + i * 60_000 + msPlayed).toISOString(),
    ms_played: msPlayed,
    master_metadata_track_name: `Track ${i}`,
    master_metadata_album_artist_name: "Pale Harbor",
    spotify_track_uri: `spotify:track:generated${i}`,
  }));
  return {
    name: "Streaming_History_Audio_generated.json",
    text: JSON.stringify(rows),
  };
}

beforeEach(async () => {
  await insertListener("alice", NOW);
  await insertListener("bob", NOW);
});

describe("importStreamingHistory", () => {
  it("stores each Play and reports what it added", async () => {
    expect(
      await importStreamingHistory(context(), [AUDIO_2023, AUDIO_2014]),
    ).toEqual({
      ok: true,
      listensAdded: 3,
      skipsAdded: 1,
      alreadyInLoom: 0,
      first: new Date("2014-06-01T09:00:00Z"),
      last: new Date("2023-03-01T10:03:50.001Z"),
    });

    const stored = await playsOf("alice");
    expect(stored.map(play => [play.trackName, play.kind])).toEqual([
      ["Morning Static", "listen"],
      ["Lanterns", "listen"],
      ["Undertow", "listen"],
      ["Glasshouse", "skip"],
    ]);
    expect(stored[1]).toEqual({
      id: expect.any(Number),
      listenerId: "alice",
      kind: "listen",
      source: "streaming_history",
      musicService: null,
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
      // Matching to MusicBrainz comes after the upload
      artistMbids: null,
      artistNames: null,
      recordingMbid: null,
      releaseGroupMbid: null,
    });
    expect(stored[0]?.skipped).toBe(null);
    expect(stored[3]).toMatchObject({ albumName: null, offline: true });
  });

  it("adds nothing when the same files are uploaded again", async () => {
    await importStreamingHistory(context(), [AUDIO_2023, AUDIO_2014]);

    expect(
      await importStreamingHistory(context(), [AUDIO_2023, AUDIO_2014]),
    ).toMatchObject({
      ok: true,
      listensAdded: 0,
      skipsAdded: 0,
      alreadyInLoom: 4,
    });
    expect(await playsOf("alice")).toHaveLength(4);
  });

  it("adds only the Plays a newer upload doesn't share with an older one", async () => {
    await importStreamingHistory(context(), [AUDIO_2014]);

    expect(
      await importStreamingHistory(context(), [AUDIO_2014, AUDIO_2023]),
    ).toMatchObject({
      ok: true,
      listensAdded: 2,
      skipsAdded: 1,
      alreadyInLoom: 1,
    });
  });

  it("counts every Play in an upload larger than one insert", async () => {
    const big = generatedHistory({ listens: 2500, skips: 1200 });

    expect(await importStreamingHistory(context(), [big])).toMatchObject({
      ok: true,
      listensAdded: 2500,
      skipsAdded: 1200,
      alreadyInLoom: 0,
    });
    expect(await playsOf("alice")).toHaveLength(3700);

    expect(await importStreamingHistory(context(), [big])).toMatchObject({
      ok: true,
      listensAdded: 0,
      skipsAdded: 0,
      alreadyInLoom: 3700,
    });
  });

  it("stores and replaces nothing when a file is refused", async () => {
    await insertListenBrainzListen(
      "alice",
      "From Spotify",
      new Date("2020-01-01T00:00:00Z"),
      "spotify.com",
    );

    expect(
      await importStreamingHistory(context(), [AUDIO_2023, BASIC_HISTORY]),
    ).toEqual({
      ok: false,
      file: "StreamingHistory_music_0.json",
      reason: "basic_history",
    });
    expect(await trackNamesOf("alice")).toEqual(["From Spotify"]);
  });

  it("replaces ListenBrainz Listens from Spotify inside the uploaded period, and keeps the rest", async () => {
    const justBefore = new Date(PERIOD_START.getTime() - 1);
    const justAfter = new Date(PERIOD_END.getTime() + 1);
    await insertListenBrainzListen(
      "alice",
      "Spotify, before",
      justBefore,
      "spotify.com",
    );
    await insertListenBrainzListen(
      "alice",
      "Spotify, at start",
      PERIOD_START,
      "spotify.com",
    );
    await insertListenBrainzListen(
      "alice",
      "Spotify, inside",
      new Date("2020-01-01T00:00:00Z"),
      "spotify.com",
    );
    // ListenBrainz may time a Spotify Listen by when it ended, i.e. the last row's ts
    await insertListenBrainzListen(
      "alice",
      "Spotify, at end",
      PERIOD_END,
      "spotify.com",
    );
    await insertListenBrainzListen(
      "alice",
      "Spotify, after",
      justAfter,
      "spotify.com",
    );
    await insertListenBrainzListen(
      "alice",
      "Bandcamp, inside",
      new Date("2020-01-02T00:00:00Z"),
      "bandcamp.com",
    );
    await insertListenBrainzListen(
      "alice",
      "Unknown player, inside",
      new Date("2020-01-03T00:00:00Z"),
      null,
    );

    await importStreamingHistory(context(), [AUDIO_2023, AUDIO_2014]);

    const fromListenBrainz = (await playsOf("alice"))
      .filter(play => play.source === "listenbrainz")
      .map(play => play.trackName);
    expect(fromListenBrainz).toEqual([
      "Spotify, before",
      "Bandcamp, inside",
      "Unknown player, inside",
      "Spotify, after",
    ]);
  });

  it("replaces nothing when the upload has no music Plays", async () => {
    await insertListenBrainzListen(
      "alice",
      "From Spotify",
      new Date("2023-04-10T19:20:00Z"),
      "spotify.com",
    );

    expect(await importStreamingHistory(context(), [VIDEO_2023])).toEqual({
      ok: true,
      listensAdded: 0,
      skipsAdded: 0,
      alreadyInLoom: 0,
      first: null,
      last: null,
    });
    expect(await trackNamesOf("alice")).toEqual(["From Spotify"]);
  });

  it("refuses anyone but the Owner and stores nothing", async () => {
    await expect(
      importStreamingHistory(context("bob"), [AUDIO_2023]),
    ).rejects.toMatchObject({ name: "LoomError", code: "not_owner" });
    expect(await playsOf("bob")).toEqual([]);
  });

  it("leaves other Listeners' Plays alone", async () => {
    await insertListenBrainzListen(
      "bob",
      "Bob's Spotify Listen",
      new Date("2020-01-01T00:00:00Z"),
      "spotify.com",
    );
    // Same start and track as one of alice's Plays
    await insertListenBrainzListen(
      "bob",
      "Lanterns",
      new Date("2023-03-01T10:00:00Z"),
      "spotify.com",
    );

    expect(
      await importStreamingHistory(context(), [AUDIO_2023, AUDIO_2014]),
    ).toMatchObject({ listensAdded: 3, skipsAdded: 1 });
    expect(await trackNamesOf("bob")).toEqual([
      "Bob's Spotify Listen",
      "Lanterns",
    ]);
  });

  it("deletes the Listener's Plays when they Leave", async () => {
    await importStreamingHistory(context(), [AUDIO_2023, AUDIO_2014]);

    await getDb(env).delete(listeners).where(eq(listeners.id, "alice"));

    expect(await playsOf("alice")).toEqual([]);
  });
});
