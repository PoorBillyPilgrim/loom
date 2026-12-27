import { env } from "cloudflare:workers";
import { asc, eq } from "drizzle-orm";
import { chunks } from "@/db/chunks";
import { beforeEach, describe, expect, it } from "vitest";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import {
  matchProgress,
  matchStreamingHistory,
} from "@/core/match-streaming-history";
import {
  importStreamingHistory,
  type StreamingHistoryFile,
} from "@/core/streaming-history";
import { getDb } from "@/db/client";
import { connections, listeners, playLookups, plays } from "@/db/schema";
import type { Clock } from "@/listenbrainz/client";
import lookup from "../fixtures/listenbrainz/metadata/lookup.json";
import { insertListener } from "../helpers/auth";
import {
  insertListenBrainzConnection,
  LISTENBRAINZ_TOKEN,
  listenBrainzMatches,
} from "../helpers/listenbrainz";

const NOW = new Date("2026-12-21T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";
const NOT = "d7a83b9e-3623-4a2f-8a19-715a8ae374a5";
const TWO_HANDS_GROUP = "7b95343d-835d-474c-bba0-0025462b36c5";
const QUEEN = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
const DAVID_BOWIE = "5441c29d-3602-4898-b1a1-b77fa23b8e50";
const UNDER_PRESSURE = "32c7e292-14f1-4080-bddf-ef852e0a4c59";
const HOT_SPACE_GROUP = "3918b90b-340e-3779-9d7e-ba1593653498";
const HOPPIPOLLA = "d9642fee-939d-4357-b697-b55f9be3a17e";

// Matching's waits don't need to pass in tests
const instantClock: Clock = { now: () => 0, sleep: () => Promise.resolve() };

/** alice is the Owner */
function context(listenerId = "alice", now = NOW): LoomContext {
  return {
    db: getDb(env),
    env: { ...env, OWNER_EMAIL: "alice@example.com" },
    listenerId,
    now,
  };
}

function step(listenerId = "alice", now = NOW) {
  return matchStreamingHistory(context(listenerId, now), {
    clock: instantClock,
  });
}

type Song = { artist: string; track: string };

let uploads = 0;

/** A Streaming History file with one Listen of each song, a minute apart */
function history(songs: Song[]): StreamingHistoryFile {
  // Each upload starts at a new day, so its Plays are new to Loom
  const start = Date.UTC(2023, 0, 1) + uploads * DAY;
  uploads += 1;
  return {
    name: "Streaming_History_Audio_2023.json",
    text: JSON.stringify(
      songs.map((song, i) => ({
        ts: new Date(start + i * 60_000 + 200_000).toISOString(),
        ms_played: 200_000,
        master_metadata_track_name: song.track,
        master_metadata_album_artist_name: song.artist,
        spotify_track_uri: `spotify:track:test${i}`,
      })),
    ),
  };
}

async function upload(songs: Song[]) {
  await importStreamingHistory(context(), [history(songs)]);
}

function generated(count: number): Song[] {
  return Array.from({ length: count }, (_, i) => ({
    artist: "Pale Harbor",
    track: `Track ${i}`,
  }));
}

function playsOf(listenerId: string) {
  return getDb(env)
    .select()
    .from(plays)
    .where(eq(plays.listenerId, listenerId))
    .orderBy(asc(plays.listenedAt));
}

async function playOf(listenerId: string, song: Song) {
  const all = await playsOf(listenerId);
  return all.filter(
    play => play.artistName === song.artist && play.trackName === song.track,
  );
}

function lookupsOf(listenerId: string) {
  return getDb(env)
    .select()
    .from(playLookups)
    .where(eq(playLookups.listenerId, listenerId));
}

/** Matched Plays as Loom stored them before it kept Artist names, one per made-up recording */
async function insertMatchesWithoutNames(count: number) {
  const recordings = Array.from(
    { length: count },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  );
  const db = getDb(env);
  for (const batch of chunks(recordings, 10)) {
    await db.insert(playLookups).values(
      batch.map(mbid => ({
        listenerId: "alice",
        artistName: "Pale Harbor",
        trackName: mbid,
        status: "matched" as const,
        artistMbids: [BIG_THIEF],
        recordingMbid: mbid,
        lookedUpAt: NOW,
      })),
    );
    await db.insert(plays).values(
      batch.map(mbid => ({
        listenerId: "alice",
        kind: "listen" as const,
        source: "streaming_history" as const,
        listenedAt: NOW,
        artistName: "Pale Harbor",
        trackName: mbid,
        artistMbids: [BIG_THIEF],
        recordingMbid: mbid,
      })),
    );
  }
}

/** Forgets the names a step stored, as if it ran before Loom kept them */
async function forgetNames() {
  await getDb(env).update(playLookups).set({ artistNames: null });
  await getDb(env).update(plays).set({ artistNames: null });
}

const sentCount = (log: { lookups: unknown[][] }) =>
  log.lookups.map(entries => entries.length);

beforeEach(async () => {
  uploads = 0;
  await insertListener("alice", NOW);
  await insertListener("bob", NOW);
  await insertListenBrainzConnection("alice");
});

describe("matchStreamingHistory", () => {
  it("gives Plays uploaded earlier their MusicBrainz IDs", async () => {
    await upload([
      { artist: "Big Thief", track: "Not" },
      { artist: "Queen & David Bowie", track: "Under Pressure" },
      { artist: "Pale Harbor", track: "Lanterns" },
      { artist: "Big Thief", track: "Not" },
    ]);
    listenBrainzMatches();

    await step();

    const bigThief = await playOf("alice", {
      artist: "Big Thief",
      track: "Not",
    });
    expect(bigThief).toHaveLength(2);
    for (const play of bigThief) {
      expect(play).toMatchObject({
        artistMbids: [BIG_THIEF],
        recordingMbid: NOT,
        releaseGroupMbid: TWO_HANDS_GROUP,
      });
    }
    expect(
      await playOf("alice", {
        artist: "Queen & David Bowie",
        track: "Under Pressure",
      }),
    ).toMatchObject([
      {
        artistMbids: [QUEEN, DAVID_BOWIE],
        recordingMbid: UNDER_PRESSURE,
        releaseGroupMbid: HOT_SPACE_GROUP,
      },
    ]);
    // Unmatched Plays keep their names (ADR 0007)
    expect(
      await playOf("alice", { artist: "Pale Harbor", track: "Lanterns" }),
    ).toMatchObject([
      {
        artistName: "Pale Harbor",
        trackName: "Lanterns",
        artistMbids: null,
        recordingMbid: null,
        releaseGroupMbid: null,
      },
    ]);
  });

  it("gives each Play the MBIDs ListenBrainz's lookup gives its names", async () => {
    const songs = lookup.map(entry => ({
      artist: entry.artist_name_arg,
      track: entry.recording_name_arg,
    }));
    await upload(songs);
    listenBrainzMatches();

    await step();

    for (const entry of lookup) {
      const [play] = await playOf("alice", {
        artist: entry.artist_name_arg,
        track: entry.recording_name_arg,
      });
      expect(play).toMatchObject({
        artistMbids: entry.artist_mbids ?? null,
        recordingMbid: entry.recording_mbid ?? null,
      });
    }
  });

  it("matches a recording ListenBrainz has no release for, without a release group", async () => {
    await upload([{ artist: "Big Thief", track: "Not" }]);
    listenBrainzMatches({ withoutRelease: [NOT] });

    expect(await step()).toMatchObject({ matched: 1, pending: 0 });
    expect(
      await playOf("alice", { artist: "Big Thief", track: "Not" }),
    ).toMatchObject([
      { artistMbids: [BIG_THIEF], recordingMbid: NOT, releaseGroupMbid: null },
    ]);
  });

  it("gives matched Plays every credited Artist's name", async () => {
    await upload([
      { artist: "Queen & David Bowie", track: "Under Pressure" },
      { artist: "Big Thief", track: "Not" },
    ]);
    listenBrainzMatches();

    await step();

    expect(
      await playOf("alice", {
        artist: "Queen & David Bowie",
        track: "Under Pressure",
      }),
    ).toMatchObject([
      {
        artistMbids: [QUEEN, DAVID_BOWIE],
        artistNames: ["Queen", "David Bowie"],
      },
    ]);
    expect(
      await playOf("alice", { artist: "Big Thief", track: "Not" }),
    ).toMatchObject([{ artistNames: ["Big Thief"] }]);
  });

  it("counts matched Plays without names as pending, and fills them without looking them up again", async () => {
    await upload([{ artist: "Queen & David Bowie", track: "Under Pressure" }]);
    listenBrainzMatches();
    await step();
    await forgetNames();

    expect(await matchProgress(context())).toMatchObject({
      plays: 1,
      matched: 1,
      pending: 1,
    });

    const log = listenBrainzMatches();
    expect(await step()).toMatchObject({ matched: 1, pending: 0 });
    expect(log.lookups).toEqual([]);
    expect(log.recordingRequests).toEqual([[UNDER_PRESSURE]]);
    expect(
      await playOf("alice", {
        artist: "Queen & David Bowie",
        track: "Under Pressure",
      }),
    ).toMatchObject([{ artistNames: ["Queen", "David Bowie"] }]);
  });

  // Left without names, the Play would stay pending and matching would never end
  it("stores no names for a recording ListenBrainz answers without artists", async () => {
    await upload([{ artist: "Queen & David Bowie", track: "Under Pressure" }]);
    listenBrainzMatches({ withoutArtists: [UNDER_PRESSURE] });

    expect(await step()).toMatchObject({ matched: 1, pending: 0 });
    expect(await lookupsOf("alice")).toMatchObject([{ artistNames: [] }]);
    expect(
      await playOf("alice", {
        artist: "Queen & David Bowie",
        track: "Under Pressure",
      }),
    ).toMatchObject([{ artistMbids: [QUEEN, DAVID_BOWIE], artistNames: null }]);
  });

  it("stores no names for a recording missing from ListenBrainz's answer", async () => {
    await upload([{ artist: "Queen & David Bowie", track: "Under Pressure" }]);
    listenBrainzMatches();
    await step();
    await forgetNames();
    listenBrainzMatches({ missingRecordings: [UNDER_PRESSURE] });

    expect(await step()).toMatchObject({ matched: 1, pending: 0 });
    expect(await lookupsOf("alice")).toMatchObject([{ artistNames: [] }]);
    expect(
      await playOf("alice", {
        artist: "Queen & David Bowie",
        track: "Under Pressure",
      }),
    ).toMatchObject([{ artistNames: null }]);
  });

  // A partial list would put names against the wrong MBIDs
  it("stores no names when a credited Artist has none in ListenBrainz's answer", async () => {
    await upload([{ artist: "Queen & David Bowie", track: "Under Pressure" }]);
    listenBrainzMatches();
    await step();
    await getDb(env)
      .update(playLookups)
      .set({ artistNames: null, artistMbids: [QUEEN, DAVID_BOWIE, BIG_THIEF] });
    listenBrainzMatches();

    expect(await step()).toMatchObject({ pending: 0 });
    expect(await lookupsOf("alice")).toMatchObject([{ artistNames: [] }]);
  });

  it("asks for names at most 5 times a step, 50 recordings at a time", async () => {
    await insertMatchesWithoutNames(251);
    const log = listenBrainzMatches();

    expect(await step()).toMatchObject({ pending: 1 });
    expect(log.recordingRequests.map(mbids => mbids.length)).toEqual([
      50, 50, 50, 50, 50,
    ]);

    expect(await step()).toMatchObject({ pending: 0 });
    expect(log.recordingRequests.map(mbids => mbids.length)).toEqual([
      50, 50, 50, 50, 50, 1,
    ]);
  });

  it("sends the Listener's ListenBrainz token", async () => {
    await upload([{ artist: "Big Thief", track: "Not" }]);
    const log = listenBrainzMatches();

    await step();

    expect(log.lookupAuthorizations).toEqual([`Token ${LISTENBRAINZ_TOKEN}`]);
  });

  it("sends each pair once, however many Plays it has", async () => {
    await upload([
      { artist: "Big Thief", track: "Not" },
      { artist: "Big Thief", track: "Not" },
      { artist: "Radiohead", track: "Creep" },
      { artist: "Big Thief", track: "Not" },
    ]);
    const log = listenBrainzMatches();

    await step();

    expect(log.lookups).toHaveLength(1);
    expect(log.lookups[0]).toEqual(
      expect.arrayContaining([
        { artist_name: "Big Thief", recording_name: "Not" },
        { artist_name: "Radiohead", recording_name: "Creep" },
      ]),
    );
    expect(log.lookups[0]).toHaveLength(2);
  });

  it("sends 50 pairs per lookup", async () => {
    await upload(generated(120));
    const log = listenBrainzMatches();

    await step();

    expect(sentCount(log)).toEqual([50, 50, 20]);
  });

  it("sends names that tidy alike once, and both get the answer", async () => {
    await upload([
      { artist: "Big Thief", track: "Not" },
      { artist: "BIG THIEF", track: "Not!" },
    ]);
    const log = listenBrainzMatches();

    await step();

    expect(sentCount(log)).toEqual([1]);
    for (const song of [
      { artist: "Big Thief", track: "Not" },
      { artist: "BIG THIEF", track: "Not!" },
    ]) {
      expect(await playOf("alice", song)).toMatchObject([
        { recordingMbid: NOT },
      ]);
    }
  });

  it("sends names ListenBrainz tidies alike once, with letters spelled the way it spells them", async () => {
    const songs = [
      { artist: "Sigur Rós", track: "Hoppípolla" },
      { artist: "Sigur Røs", track: "Hoppipolla" },
    ];
    await upload(songs);
    const log = listenBrainzMatches();

    await step();

    expect(sentCount(log)).toEqual([1]);
    for (const song of songs) {
      expect(await playOf("alice", song)).toMatchObject([
        { recordingMbid: HOPPIPOLLA },
      ]);
    }
  });

  it("sends names that differ by an underscore apart, as ListenBrainz keeps it", async () => {
    await upload([
      { artist: "BigThief", track: "Not" },
      { artist: "Big_Thief", track: "Not" },
    ]);
    const log = listenBrainzMatches();

    await step();

    expect(sentCount(log)).toEqual([2]);
    expect(
      await playOf("alice", { artist: "BigThief", track: "Not" }),
    ).toMatchObject([{ recordingMbid: NOT }]);
    expect(
      await playOf("alice", { artist: "Big_Thief", track: "Not" }),
    ).toMatchObject([{ recordingMbid: null }]);
  });

  it("sends a whitespace-only name, which ListenBrainz answers with no match", async () => {
    await upload([{ artist: " ", track: "Not" }]);
    const log = listenBrainzMatches();

    await step();

    expect(log.lookups).toEqual([
      [{ artist_name: " ", recording_name: "Not" }],
    ]);
    expect(await lookupsOf("alice")).toMatchObject([
      { artistName: " ", status: "no_match" },
    ]);
  });

  it("never sends a pair over 250 characters", async () => {
    const tooLong = { artist: "A".repeat(200), track: "B".repeat(51) };
    await upload([tooLong]);
    const log = listenBrainzMatches();

    await step();
    await step("alice", new Date(NOW.getTime() + 30 * DAY));

    expect(log.lookups).toHaveLength(0);
    expect(await lookupsOf("alice")).toMatchObject([
      { artistName: tooLong.artist, status: "too_long" },
    ]);
  });

  it("counts characters, not UTF-16 code units, toward the limit", async () => {
    // 125 emoji are 250 code units but 125 characters
    const song = { artist: "🎵".repeat(125), track: "x" };
    await upload([song]);
    const log = listenBrainzMatches();

    await step();

    expect(log.lookups).toEqual([
      [{ artist_name: song.artist, recording_name: "x" }],
    ]);
  });

  it("asks only about new pairs on a later upload", async () => {
    await upload([{ artist: "Big Thief", track: "Not" }]);
    listenBrainzMatches();
    await step();

    await upload([
      { artist: "Big Thief", track: "Not" },
      { artist: "Radiohead", track: "Creep" },
    ]);
    const log = listenBrainzMatches();
    await step();

    expect(log.lookups).toEqual([
      [{ artist_name: "Radiohead", recording_name: "Creep" }],
    ]);
    const bigThief = await playOf("alice", {
      artist: "Big Thief",
      track: "Not",
    });
    expect(bigThief.map(play => play.recordingMbid)).toEqual([NOT, NOT]);
  });

  it("gives a later upload's Plays the MBIDs already looked up, with no step", async () => {
    await upload([{ artist: "Big Thief", track: "Not" }]);
    listenBrainzMatches();
    await step();

    await upload([{ artist: "Big Thief", track: "Not" }]);

    const bigThief = await playOf("alice", {
      artist: "Big Thief",
      track: "Not",
    });
    expect(bigThief.map(play => play.recordingMbid)).toEqual([NOT, NOT]);
    expect(bigThief.map(play => play.artistNames)).toEqual([
      ["Big Thief"],
      ["Big Thief"],
    ]);
    expect(await matchProgress(context())).toMatchObject({
      plays: 2,
      matched: 2,
      pending: 0,
    });
  });

  it("asks again about a no match after 7 days", async () => {
    await upload([{ artist: "Big Thief", track: "Not" }]);
    listenBrainzMatches({ knows: false });
    await step();

    const sixDaysLater = listenBrainzMatches();
    await step("alice", new Date(NOW.getTime() + 6 * DAY));
    expect(sixDaysLater.lookups).toHaveLength(0);

    const eightDaysLater = listenBrainzMatches();
    await step("alice", new Date(NOW.getTime() + 8 * DAY));
    expect(sentCount(eightDaysLater)).toEqual([1]);
    expect(
      await playOf("alice", { artist: "Big Thief", track: "Not" }),
    ).toMatchObject([
      { recordingMbid: NOT, releaseGroupMbid: TWO_HANDS_GROUP },
    ]);
  });

  it("writes nothing from a batch whose release groups failed, and redoes it", async () => {
    await upload([{ artist: "Big Thief", track: "Not" }]);
    // Every try, retries included
    listenBrainzMatches({ failRecording: () => true });

    await expect(step()).rejects.toEqual(
      new LoomError("listenbrainz_unavailable"),
    );
    expect(await lookupsOf("alice")).toEqual([]);

    const log = listenBrainzMatches();
    await step();

    expect(sentCount(log)).toEqual([1]);
    expect(
      await playOf("alice", { artist: "Big Thief", track: "Not" }),
    ).toMatchObject([
      { recordingMbid: NOT, releaseGroupMbid: TWO_HANDS_GROUP },
    ]);
  });

  it("keeps earlier batches when a later one fails, and picks up from there", async () => {
    await upload(generated(60));
    // The second lookup and its retries
    listenBrainzMatches({ failLookup: call => call >= 1 });

    await expect(step()).rejects.toEqual(
      new LoomError("listenbrainz_unavailable"),
    );
    expect(await lookupsOf("alice")).toHaveLength(50);

    const log = listenBrainzMatches();
    await step();

    expect(sentCount(log)).toEqual([10]);
  });

  it("stops after 5 lookups, and the next step carries on", async () => {
    await upload(generated(260));
    const log = listenBrainzMatches();

    expect(await step()).toMatchObject({ pending: 10 });
    expect(sentCount(log)).toEqual([50, 50, 50, 50, 50]);

    expect(await step()).toMatchObject({ pending: 0 });
    expect(sentCount(log)).toEqual([50, 50, 50, 50, 50, 10]);
  });

  it("leaves ListenBrainz's own Listens alone", async () => {
    await getDb(env).insert(plays).values({
      listenerId: "alice",
      kind: "listen",
      source: "listenbrainz",
      musicService: "spotify.com",
      listenedAt: NOW,
      trackName: "Creep",
      artistName: "Radiohead",
    });
    await upload([{ artist: "Big Thief", track: "Not" }]);
    const log = listenBrainzMatches();

    expect(await step()).toMatchObject({ plays: 1, matched: 1, pending: 0 });
    expect(log.lookups).toEqual([
      [{ artist_name: "Big Thief", recording_name: "Not" }],
    ]);
    expect(
      await playOf("alice", { artist: "Radiohead", track: "Creep" }),
    ).toMatchObject([{ recordingMbid: null }]);
  });

  it("refuses anyone but the Owner", async () => {
    await insertListenBrainzConnection("bob");
    await getDb(env).insert(plays).values({
      listenerId: "bob",
      kind: "listen",
      source: "streaming_history",
      listenedAt: NOW,
      trackName: "Not",
      artistName: "Big Thief",
    });
    const log = listenBrainzMatches();

    await expect(step("bob")).rejects.toEqual(new LoomError("not_owner"));
    expect(log.lookups).toHaveLength(0);
  });

  it("needs ListenBrainz linked", async () => {
    await getDb(env)
      .delete(connections)
      .where(eq(connections.listenerId, "alice"));
    await upload([{ artist: "Big Thief", track: "Not" }]);
    const log = listenBrainzMatches();

    await expect(step()).rejects.toEqual(
      new LoomError("listenbrainz_not_connected"),
    );
    expect(log.lookups).toHaveLength(0);
  });

  it("leaves other Listeners' Plays alone", async () => {
    await getDb(env).insert(plays).values({
      listenerId: "bob",
      kind: "listen",
      source: "streaming_history",
      listenedAt: NOW,
      trackName: "Not",
      artistName: "Big Thief",
    });
    await upload([{ artist: "Big Thief", track: "Not" }]);
    listenBrainzMatches();

    await step();

    expect(await playsOf("alice")).toMatchObject([{ recordingMbid: NOT }]);
    expect(await playsOf("bob")).toMatchObject([{ recordingMbid: null }]);
    expect(await lookupsOf("bob")).toEqual([]);
  });

  it("deletes a Listener's lookups when they Leave", async () => {
    await upload([{ artist: "Big Thief", track: "Not" }]);
    listenBrainzMatches();
    await step();
    expect(await lookupsOf("alice")).toHaveLength(1);

    await getDb(env).delete(listeners).where(eq(listeners.id, "alice"));

    expect(await lookupsOf("alice")).toEqual([]);
  });
});

describe("matchProgress", () => {
  const songs = [
    { artist: "Big Thief", track: "Not" },
    { artist: "Big Thief", track: "Not" },
    { artist: "Pale Harbor", track: "Lanterns" },
    { artist: "A".repeat(200), track: "B".repeat(51) },
  ];

  it("counts every Play as pending before matching", async () => {
    await upload(songs);

    expect(await matchProgress(context())).toEqual({
      plays: 4,
      matched: 0,
      notFound: 0,
      pending: 4,
      listenBrainzLinked: true,
    });
  });

  it("counts Plays matched and not found", async () => {
    await upload(songs);
    listenBrainzMatches();
    await step();

    expect(await matchProgress(context())).toEqual({
      plays: 4,
      matched: 2,
      notFound: 2,
      pending: 0,
      listenBrainzLinked: true,
    });
  });

  it("counts a no match as pending again after 7 days", async () => {
    await upload(songs);
    listenBrainzMatches();
    await step();

    expect(
      await matchProgress(context("alice", new Date(NOW.getTime() + 8 * DAY))),
    ).toEqual({
      plays: 4,
      matched: 2,
      notFound: 1,
      pending: 1,
      listenBrainzLinked: true,
    });
  });

  it("says when ListenBrainz isn't linked", async () => {
    await insertListener("carol", NOW);
    const carol = {
      ...context("carol"),
      env: { ...env, OWNER_EMAIL: "carol@example.com" },
    };
    await importStreamingHistory(carol, [history(songs)]);

    expect(await matchProgress(carol)).toEqual({
      plays: 4,
      matched: 0,
      notFound: 0,
      pending: 4,
      listenBrainzLinked: false,
    });
  });

  it("refuses anyone but the Owner", async () => {
    await expect(matchProgress(context("bob"))).rejects.toEqual(
      new LoomError("not_owner"),
    );
  });
});
