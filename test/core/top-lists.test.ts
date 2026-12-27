import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { LoomContext } from "@/core/context";
import type { Range } from "@/core/range";
import { topList, topLists, type TopRow } from "@/core/top-lists";
import { getDb } from "@/db/client";
import { plays } from "@/db/schema";
import { insertListener } from "../helpers/auth";

// Saturday Dec 26, 11:00 in Los Angeles
const NOW = new Date("2026-12-26T19:00:00Z");
const LOS_ANGELES = "America/Los_Angeles";

const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";
const QUEEN = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
const DAVID_BOWIE = "5441c29d-3602-4898-b1a1-b77fa23b8e50";
const SIGUR_ROS = "f6f2326f-6b25-4170-b89d-e235b25508e8";
const MITSKI = "fa58cf24-0e44-421d-8519-8bf461dcfaa5";
// Two different bands called Nirvana
const NIRVANA_US = "5b11f4ce-a62d-471e-81fc-a69a8278c7da";
const NIRVANA_UK = "9282c8b4-ca0b-4c6b-b7e3-4f7762dfc4d6";
const NOT = "d7a83b9e-3623-4a2f-8a19-715a8ae374a5";
const UNDER_PRESSURE = "32c7e292-14f1-4080-bddf-ef852e0a4c59";
const TWO_HANDS_GROUP = "7b95343d-835d-474c-bba0-0025462b36c5";
const COMPILATION_GROUP = "11111111-2222-4333-8444-555555555555";

type PlaySpec = {
  listenerId?: string;
  kind?: "listen" | "skip";
  source?: "streaming_history" | "listenbrainz";
  at?: string;
  artist: string;
  track?: string;
  album?: string | null;
  artistMbids?: string[];
  artistNames?: string[];
  recordingMbid?: string;
  releaseGroupMbid?: string;
};

let played = 0;

/** One Play. Without `at`, Plays are a minute apart from Dec 10 */
async function play({
  listenerId = "alice",
  kind = "listen",
  source = "streaming_history",
  at,
  artist,
  track = `Track ${played}`,
  album = null,
  artistMbids,
  artistNames,
  recordingMbid,
  releaseGroupMbid,
}: PlaySpec) {
  const listenedAt = at
    ? new Date(at)
    : new Date(Date.UTC(2026, 11, 10) + played * 60_000);
  played += 1;
  await getDb(env).insert(plays).values({
    listenerId,
    kind,
    source,
    listenedAt,
    artistName: artist,
    trackName: track,
    albumName: album,
    artistMbids,
    artistNames,
    recordingMbid,
    releaseGroupMbid,
  });
}

async function playTimes(times: number, spec: PlaySpec) {
  for (let i = 0; i < times; i += 1) await play(spec);
}

function context(listenerId = "alice"): LoomContext {
  return { db: getDb(env), env, listenerId, now: NOW };
}

function listsFor(range: Range = "all_time", listenerId = "alice") {
  return topLists(context(listenerId), range, LOS_ANGELES);
}

function listFor(list: "artists" | "albums" | "tracks", count: number) {
  return topList(context(), list, "all_time", LOS_ANGELES, count);
}

// e.g. [["Big Thief", 3]] for Artists, [["Two Hands", "Big Thief", 3]] for Albums and Tracks
const artistRows = (rows: TopRow[]) => rows.map(row => [row.name, row.listens]);
const rowsWithArtist = (rows: TopRow[]) =>
  rows.map(row => [row.name, row.artist, row.listens]);

const UNDER_PRESSURE_PLAY = {
  artist: "Queen & David Bowie",
  track: "Under Pressure",
  artistMbids: [QUEEN, DAVID_BOWIE],
  recordingMbid: UNDER_PRESSURE,
};

beforeEach(async () => {
  played = 0;
  await insertListener("alice");
  await insertListener("bob");
});

describe("counting", () => {
  it("ranks by Listens, ties going to the most recent", async () => {
    await playTimes(3, { artist: "Pale Harbor" });
    await play({ artist: "Bravo", at: "2026-12-19T12:00:00Z" });
    await play({ artist: "Bravo", at: "2026-12-20T12:00:00Z" });
    await play({ artist: "Charlie", at: "2026-12-24T12:00:00Z" });
    await play({ artist: "Charlie", at: "2026-12-25T12:00:00Z" });

    const { artists } = await listsFor();

    expect(artistRows(artists)).toEqual([
      ["Pale Harbor", 3],
      ["Charlie", 2],
      ["Bravo", 2],
    ]);
  });

  it("never counts Skips", async () => {
    await play({ artist: "Big Thief", track: "Not", album: "Two Hands" });
    await playTimes(2, {
      kind: "skip",
      artist: "Pale Harbor",
      track: "Lanterns",
      album: "Low Tide",
    });

    const lists = await listsFor();

    expect(artistRows(lists.artists)).toEqual([["Big Thief", 1]]);
    expect(rowsWithArtist(lists.albums)).toEqual([
      ["Two Hands", "Big Thief", 1],
    ]);
    expect(rowsWithArtist(lists.tracks)).toEqual([["Not", "Big Thief", 1]]);
  });

  it("counts only the Listener's own Listens", async () => {
    await play({ artist: "Big Thief" });
    await playTimes(2, { listenerId: "bob", artist: "Mitski" });

    expect(artistRows((await listsFor()).artists)).toEqual([["Big Thief", 1]]);
    expect(artistRows((await listsFor("all_time", "bob")).artists)).toEqual([
      ["Mitski", 2],
    ]);
  });

  it("counts only Listens in the Range, in the Listener's time zone", async () => {
    // Nov 30, 22:30 in Los Angeles
    await play({ artist: "November", at: "2026-12-01T06:30:00Z" });
    // Dec 1, 00:30 in Los Angeles
    await play({ artist: "December", at: "2026-12-01T08:30:00Z" });

    expect(artistRows((await listsFor("this_month")).artists)).toEqual([
      ["December", 1],
    ]);
    expect(artistRows((await listsFor("all_time")).artists)).toEqual([
      ["December", 1],
      ["November", 1],
    ]);
  });

  it("counts a shared credit once for each Artist", async () => {
    await playTimes(2, {
      ...UNDER_PRESSURE_PLAY,
      artistNames: ["Queen", "David Bowie"],
    });

    const lists = await listsFor();

    expect(artistRows(lists.artists)).toEqual([
      ["David Bowie", 2],
      ["Queen", 2],
    ]);
    expect(rowsWithArtist(lists.tracks)).toEqual([
      ["Under Pressure", "Queen & David Bowie", 2],
    ]);
  });

  it("counts a credit without MBIDs as one Artist", async () => {
    await play({ artist: "Simon & Garfunkel" });

    expect((await listsFor()).artists).toEqual([
      {
        key: "name:simongarfunkel",
        name: "Simon & Garfunkel",
        artist: null,
        listens: 1,
        mbid: null,
      },
    ]);
  });

  it("shows one Artist for Listens from Streaming History and ListenBrainz", async () => {
    const bigThief = {
      artist: "Big Thief",
      artistMbids: [BIG_THIEF],
      artistNames: ["Big Thief"],
    };
    await play({ ...bigThief, source: "streaming_history" });
    await play({ ...bigThief, source: "listenbrainz" });

    expect((await listsFor()).artists).toEqual([
      {
        key: BIG_THIEF,
        name: "Big Thief",
        artist: null,
        listens: 2,
        mbid: BIG_THIEF,
      },
    ]);
  });

  it("shows at most 10 rows", async () => {
    for (let i = 0; i < 12; i += 1) {
      await play({ artist: `Artist ${i}`, track: `Track ${i}`, album: "A" });
    }

    const lists = await listsFor();

    expect(lists.artists).toHaveLength(10);
    expect(lists.albums).toHaveLength(10);
    expect(lists.tracks).toHaveLength(10);
  });
});

describe("one Top List, with a count", () => {
  it.each(["artists", "albums", "tracks"] as const)(
    "returns as many %s as asked for, most recent first on a tie",
    async list => {
      for (let i = 1; i <= 30; i += 1) {
        await play({
          artist: `Artist ${i}`,
          track: `Track ${i}`,
          album: `Album ${i}`,
        });
      }

      const rows = await listFor(list, 25);

      expect(rows).toHaveLength(25);
      expect(rows[0].name).toMatch(/ 30$/);
      expect(rows[24].name).toMatch(/ 6$/);
    },
  );

  it.each(["artists", "albums", "tracks"] as const)(
    "returns the page's %s in the page's order, just more of them",
    async list => {
      // Ties, MBIDs, a name-only Listen joining an MBID group, and more than 10 groups
      await playTimes(3, {
        artist: "Big Thief",
        track: "Not",
        album: "Two Hands",
        artistMbids: [BIG_THIEF],
        artistNames: ["Big Thief"],
        recordingMbid: NOT,
        releaseGroupMbid: TWO_HANDS_GROUP,
      });
      await play({ artist: "big thief", track: "not", album: "two hands" });
      await playTimes(2, { ...UNDER_PRESSURE_PLAY, album: "Hot Space" });
      for (let i = 1; i <= 12; i += 1) {
        await play({
          artist: `Artist ${i}`,
          track: `Track ${i}`,
          album: `Album ${i}`,
        });
      }

      const rows = await listFor(list, 25);
      const page = (await listsFor())[list];

      expect(page).toHaveLength(10);
      expect(rows.length).toBeGreaterThan(10);
      expect(rows.slice(0, 10)).toEqual(page);
    },
  );
});

describe("MusicBrainz IDs", () => {
  it("carries each Top List row's MBID, or null for a name-only group", async () => {
    await playTimes(2, {
      artist: "Big Thief",
      track: "Not",
      album: "Two Hands",
      artistMbids: [BIG_THIEF],
      artistNames: ["Big Thief"],
      recordingMbid: NOT,
      releaseGroupMbid: TWO_HANDS_GROUP,
    });
    // Joins the MBID groups by name. Earlier, so the shown names stay the MBID Listens'
    await play({
      artist: "big thief",
      track: "not",
      album: "two hands",
      at: "2026-12-01T12:00:00Z",
    });
    await play({ artist: "Pale Harbor", track: "Lanterns", album: "Low Tide" });

    const lists = await listsFor();
    const mbids = (rows: TopRow[]) => rows.map(row => [row.name, row.mbid]);

    expect(mbids(lists.artists)).toEqual([
      ["Big Thief", BIG_THIEF],
      ["Pale Harbor", null],
    ]);
    expect(mbids(lists.albums)).toEqual([
      ["Two Hands", TWO_HANDS_GROUP],
      ["Low Tide", null],
    ]);
    expect(mbids(lists.tracks)).toEqual([
      ["Not", NOT],
      ["Lanterns", null],
    ]);
  });
});

describe("grouping", () => {
  it("joins a name-only Artist to the one MBID Artist with that tidied name", async () => {
    await play({ artist: "sigur ros" });
    await playTimes(2, {
      artist: "Sigur Rós",
      artistMbids: [SIGUR_ROS],
      artistNames: ["Sigur Rós"],
    });

    expect((await listsFor()).artists).toEqual([
      {
        key: SIGUR_ROS,
        name: "Sigur Rós",
        artist: null,
        listens: 3,
        mbid: SIGUR_ROS,
      },
    ]);
  });

  it("keeps a name-only Artist apart when two MBID Artists share the name", async () => {
    const nirvana = { artist: "Nirvana", artistNames: ["Nirvana"] };
    await playTimes(3, { ...nirvana, artistMbids: [NIRVANA_US] });
    await playTimes(2, { ...nirvana, artistMbids: [NIRVANA_UK] });
    await play({ artist: "Nirvana" });

    expect(
      (await listsFor()).artists.map(row => [row.key, row.listens]),
    ).toEqual([
      [NIRVANA_US, 3],
      [NIRVANA_UK, 2],
      ["name:nirvana", 1],
    ]);
  });

  it("joins name-only Albums and Tracks by artist and name", async () => {
    await play({
      artist: "Big Thief",
      track: "Not",
      album: "Two Hands",
      artistMbids: [BIG_THIEF],
      artistNames: ["Big Thief"],
      recordingMbid: NOT,
      releaseGroupMbid: TWO_HANDS_GROUP,
    });
    await play({ artist: "big thief", track: "not", album: "two hands" });

    const lists = await listsFor();

    expect(lists.albums.map(row => [row.key, row.listens])).toEqual([
      [TWO_HANDS_GROUP, 2],
    ]);
    expect(lists.tracks.map(row => [row.key, row.listens])).toEqual([[NOT, 2]]);
  });

  it("keeps name-only Albums with the same name apart by artist", async () => {
    await play({ artist: "Pale Harbor", album: "Greatest Hits" });
    await play({ artist: "Big Thief", album: "Greatest Hits" });

    expect(rowsWithArtist((await listsFor()).albums)).toEqual([
      ["Greatest Hits", "Big Thief", 1],
      ["Greatest Hits", "Pale Harbor", 1],
    ]);
  });

  it("shows the name from the group's most recent Listen", async () => {
    const not = {
      artist: "Big Thief",
      artistMbids: [BIG_THIEF],
      recordingMbid: NOT,
    };
    await play({ ...not, track: "Not", at: "2026-12-10T12:00:00Z" });
    await play({ ...not, track: "Not - Live", at: "2026-12-12T12:00:00Z" });

    expect(rowsWithArtist((await listsFor()).tracks)).toEqual([
      ["Not - Live", "Big Thief", 2],
    ]);
  });

  it("shows a compilation's track artist from the most recent Listen", async () => {
    const compilation = {
      album: "Indie Mixtape",
      releaseGroupMbid: COMPILATION_GROUP,
    };
    await play({
      ...compilation,
      artist: "Big Thief",
      artistMbids: [BIG_THIEF],
      at: "2026-12-10T12:00:00Z",
    });
    await play({
      ...compilation,
      artist: "Mitski",
      artistMbids: [MITSKI],
      at: "2026-12-12T12:00:00Z",
    });

    expect(rowsWithArtist((await listsFor()).albums)).toEqual([
      ["Indie Mixtape", "Mitski", 2],
    ]);
  });

  it("leaves Listens without an album name out of Albums", async () => {
    await play({ artist: "Big Thief", track: "Not", album: null });
    await play({ artist: "Big Thief", track: "Shark Smile", album: "" });
    await play({ artist: "Big Thief", track: "Masterpiece", album: "  " });

    const lists = await listsFor();

    expect(lists.albums).toEqual([]);
    expect(artistRows(lists.artists)).toEqual([["Big Thief", 3]]);
    expect(lists.tracks).toHaveLength(3);
  });
});

describe("Artist names before matching fills them", () => {
  it("names an Artist from a Listen where they're the only credit", async () => {
    await play({
      artist: "David Bowie",
      artistMbids: [DAVID_BOWIE],
      at: "2026-12-10T12:00:00Z",
    });
    await play({ ...UNDER_PRESSURE_PLAY, at: "2026-12-12T12:00:00Z" });

    expect(artistRows((await listsFor()).artists)).toEqual([
      ["David Bowie", 2],
      ["Queen & David Bowie", 1],
    ]);
  });

  it("falls back to the combined credit when there's no other name", async () => {
    await play(UNDER_PRESSURE_PLAY);

    expect((await listsFor()).artists).toEqual([
      {
        key: QUEEN,
        name: "Queen & David Bowie",
        artist: null,
        listens: 1,
        mbid: QUEEN,
      },
      {
        key: DAVID_BOWIE,
        name: "Queen & David Bowie",
        artist: null,
        listens: 1,
        mbid: DAVID_BOWIE,
      },
    ]);
  });

  // [] means ListenBrainz couldn't name every credited Artist
  it.each([[["Queen"]], [[]]])(
    "treats names that don't line up with the MBIDs as missing: %j",
    async artistNames => {
      await play({ ...UNDER_PRESSURE_PLAY, artistNames });

      expect(artistRows((await listsFor()).artists)).toEqual([
        ["Queen & David Bowie", 1],
        ["Queen & David Bowie", 1],
      ]);
    },
  );
});
