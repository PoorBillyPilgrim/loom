import { env } from "cloudflare:workers";
import { and, asc, eq } from "drizzle-orm";
import { HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { fetchNewListens } from "@/core/fetch-listens";
import { getDb } from "@/db/client";
import { connections, plays } from "@/db/schema";
import type { Clock } from "@/listenbrainz/client";
import { insertListener } from "../helpers/auth";
import {
  insertListenBrainzConnection,
  LISTENBRAINZ_TOKEN,
  listenBrainzListens,
  listenBrainzMatches,
  type ListenSpec,
} from "../helpers/listenbrainz";

const NOW = new Date("2026-12-21T12:00:00Z");
const MINUTE = 60 * 1000;
const DAY_S = 24 * 60 * 60;
// When insertListenBrainzConnection links ListenBrainz, in seconds
const LINKED_TS = new Date("2026-11-29T12:00:00Z").getTime() / 1000;

const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";
const NOT = "d7a83b9e-3623-4a2f-8a19-715a8ae374a5";
const TWO_HANDS_GROUP = "7b95343d-835d-474c-bba0-0025462b36c5";
const QUEEN = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
const DAVID_BOWIE = "5441c29d-3602-4898-b1a1-b77fa23b8e50";
const UNDER_PRESSURE = "32c7e292-14f1-4080-bddf-ef852e0a4c59";
const HOT_SPACE_GROUP = "3918b90b-340e-3779-9d7e-ba1593653498";

// Pacing waits don't need to pass in tests
const instantClock: Clock = { now: () => 0, sleep: () => Promise.resolve() };

function context(listenerId = "alice", now = NOW): LoomContext {
  return { db: getDb(env), env, listenerId, now };
}

function fetchFor(listenerId = "alice", now = NOW) {
  return fetchNewListens(context(listenerId, now), { clock: instantClock });
}

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
const at = (iso: string) => new Date(iso);

type PlaySpec = {
  kind?: "listen" | "skip";
  source?: "streaming_history" | "listenbrainz";
  listenedAt: Date;
  msPlayed?: number | null;
  track?: string;
  musicService?: string | null;
};

async function insertPlay(
  listenerId: string,
  {
    kind = "listen",
    source = "streaming_history",
    listenedAt,
    msPlayed = source === "streaming_history" ? 200_000 : null,
    track = "Lanterns",
    musicService = null,
  }: PlaySpec,
) {
  await getDb(env).insert(plays).values({
    listenerId,
    kind,
    source,
    listenedAt,
    msPlayed,
    trackName: track,
    artistName: "Pale Harbor",
    musicService,
  });
}

function fetchedPlays(listenerId = "alice") {
  return getDb(env)
    .select()
    .from(plays)
    .where(
      and(eq(plays.listenerId, listenerId), eq(plays.source, "listenbrainz")),
    )
    .orderBy(asc(plays.listenedAt), asc(plays.trackName));
}

async function fetchedTracks(listenerId = "alice") {
  return (await fetchedPlays(listenerId)).map(play => play.trackName);
}

async function listensFetchedAt(listenerId = "alice") {
  const [connection] = await getDb(env)
    .select({ listensFetchedAt: connections.listensFetchedAt })
    .from(connections)
    .where(eq(connections.listenerId, listenerId));
  return connection.listensFetchedAt;
}

async function setListensFetchedAt(date: Date, listenerId = "alice") {
  await getDb(env)
    .update(connections)
    .set({ listensFetchedAt: date })
    .where(eq(connections.listenerId, listenerId));
}

/** count listens a second apart from start, named Track 0, Track 1… */
function manyListens(count: number, start: Date): ListenSpec[] {
  return Array.from({ length: count }, (_, i) => ({
    at: new Date(start.getTime() + i * 1000),
    track: `Track ${i}`,
  }));
}

beforeEach(async () => {
  await insertListener("alice");
  await insertListenBrainzConnection("alice");
});

describe("where a fetch starts", () => {
  it("asks for listens from one second before the newest Streaming History Listen", async () => {
    await insertPlay("alice", {
      listenedAt: at("2026-12-20T08:00:00.400Z"),
    });
    await insertPlay("alice", {
      listenedAt: at("2026-12-20T07:00:00Z"),
      track: "Earlier",
    });
    const log = listenBrainzListens([]);

    await fetchFor();

    expect(log.requests).toEqual([
      {
        user: "lb-alice",
        minTs: seconds(at("2026-12-20T08:00:00Z")) - 1,
        count: 1000,
        authorization: `Token ${LISTENBRAINZ_TOKEN}`,
      },
    ]);
  });

  it("starts from a Skip when it's the newest Play", async () => {
    await insertPlay("alice", { listenedAt: at("2026-12-20T08:00:00Z") });
    await insertPlay("alice", {
      kind: "skip",
      listenedAt: at("2026-12-20T08:10:05.700Z"),
      msPlayed: 4_000,
    });
    const log = listenBrainzListens([]);

    await fetchFor();

    expect(log.requests.map(request => request.minTs)).toEqual([
      seconds(at("2026-12-20T08:10:05Z")) - 1,
    ]);
  });

  it("starts from a Listen fetched earlier when it's the newest Play", async () => {
    await insertPlay("alice", { listenedAt: at("2026-12-20T08:00:00Z") });
    await insertPlay("alice", {
      source: "listenbrainz",
      listenedAt: at("2026-12-21T09:15:00Z"),
    });
    const log = listenBrainzListens([]);

    await fetchFor();

    expect(log.requests.map(request => request.minTs)).toEqual([
      seconds(at("2026-12-21T09:15:00Z")) - DAY_S,
    ]);
  });

  it("fetches a listen that reached ListenBrainz after a newer one was fetched", async () => {
    await insertPlay("alice", {
      source: "listenbrainz",
      listenedAt: at("2026-12-21T11:40:00Z"),
      track: "Lanterns",
    });
    listenBrainzListens([
      { at: at("2026-12-21T11:30:00Z"), track: "Late" },
      {
        at: at("2026-12-21T11:40:00Z"),
        track: "Lanterns",
        artist: "Pale Harbor",
      },
    ]);

    expect(await fetchFor()).toEqual({ status: "fetched", added: 1 });
    expect(await fetchedTracks()).toEqual(["Late", "Lanterns"]);
  });

  it("looks back no further than the Streaming History's last Play", async () => {
    await insertPlay("alice", { listenedAt: at("2026-12-21T10:00:00Z") });
    await insertPlay("alice", {
      source: "listenbrainz",
      listenedAt: at("2026-12-21T11:40:00Z"),
    });
    const log = listenBrainzListens([]);

    await fetchFor();

    expect(log.requests.map(request => request.minTs)).toEqual([
      seconds(at("2026-12-21T10:00:00Z")) - 1,
    ]);
  });

  it("looks back no further than linking without a Streaming History", async () => {
    await insertPlay("alice", {
      source: "listenbrainz",
      listenedAt: at("2026-11-29T13:00:00Z"),
    });
    const log = listenBrainzListens([]);

    await fetchFor();

    expect(log.requests.map(request => request.minTs)).toEqual([LINKED_TS]);
  });

  it("starts when ListenBrainz was linked when Loom has no Plays", async () => {
    const log = listenBrainzListens([
      { at: at("2026-11-29T11:59:00Z"), track: "Before linking" },
      { at: at("2026-11-29T12:30:00Z"), track: "After linking" },
    ]);

    await fetchFor();

    expect(log.requests.map(request => request.minTs)).toEqual([LINKED_TS]);
    expect(await fetchedTracks()).toEqual(["After linking"]);
  });

  it("starts from the Listener's own Plays only", async () => {
    await insertListener("bob");
    await insertListenBrainzConnection("bob");
    await insertPlay("alice", { listenedAt: at("2026-12-20T08:00:00Z") });
    const log = listenBrainzListens([
      { at: at("2026-12-01T10:00:00Z"), track: "Not" },
    ]);

    await fetchFor("bob");

    expect(log.requests).toMatchObject([{ user: "lb-bob", minTs: LINKED_TS }]);
    expect(await fetchedTracks("bob")).toEqual(["Not"]);
    expect(await fetchedTracks("alice")).toEqual([]);
  });
});

describe("paging", () => {
  it("stops after maxPages full pages without counting the fetch as finished", async () => {
    const log = listenBrainzListens(
      manyListens(2500, at("2026-12-01T00:00:00Z")),
    );

    const result = await fetchNewListens(context(), {
      clock: instantClock,
      maxPages: 2,
    });

    expect(result).toEqual({ status: "partial", added: 1999 });
    expect(log.requests).toHaveLength(2);
    expect(await listensFetchedAt()).toBeNull();
  });

  it("carries on from the newest Listen after stopping early", async () => {
    const start = at("2026-12-01T00:00:00Z");
    const log = listenBrainzListens(manyListens(2500, start));
    await fetchNewListens(context(), { clock: instantClock, maxPages: 2 });

    const result = await fetchFor();

    // Listen 1998 was the newest stored by the stopped fetch
    expect(log.requests[2].minTs).toBe(seconds(start) + 1998 - DAY_S);
    expect(result).toEqual({ status: "fetched", added: 501 });
    expect(await fetchedTracks()).toHaveLength(2500);
  });

  it("asks again from one second before a full page's newest listen, until a page isn't full", async () => {
    const start = at("2026-12-01T00:00:00Z");
    const log = listenBrainzListens(manyListens(1003, start));

    const result = await fetchFor();

    // Listen 999 comes back on the second page and is stored once
    expect(log.requests.map(request => request.minTs)).toEqual([
      LINKED_TS,
      seconds(start) + 998,
    ]);
    expect(result).toEqual({ status: "fetched", added: 1003 });
    expect(await fetchedPlays()).toHaveLength(1003);
  });

  it("moves on from a full page that all shares one second", async () => {
    const second = at("2026-12-01T00:00:00Z");
    const sameSecond = Array.from({ length: 1000 }, (_, i) => ({
      at: second,
      track: `Track ${i}`,
    }));
    const log = listenBrainzListens([
      ...sameSecond,
      { at: at("2026-12-01T00:00:05Z"), track: "Later" },
    ]);

    await fetchFor();

    expect(log.requests.map(request => request.minTs)).toEqual([
      LINKED_TS,
      seconds(second) - 1,
      seconds(second),
    ]);
    expect(await fetchedPlays()).toHaveLength(1001);
  });

  it("keeps the pages stored before ListenBrainz fails", async () => {
    const log = listenBrainzListens(
      manyListens(1003, at("2026-12-01T00:00:00Z")),
      {
        fail: call =>
          call === 1
            ? HttpResponse.json({ code: 429 }, { status: 429 })
            : undefined,
      },
    );

    await expect(fetchFor()).rejects.toEqual(
      new LoomError("listenbrainz_rate_limited"),
    );
    expect(log.requests).toHaveLength(2);
    expect(await fetchedPlays()).toHaveLength(1000);
  });
});

describe("what a fetched Listen keeps", () => {
  it("keeps names, album, MBIDs and where ListenBrainz got it", async () => {
    listenBrainzListens([
      {
        at: at("2026-12-20T09:00:00Z"),
        artist: "Big Thief",
        track: "Not",
        album: "Two Hands",
        musicService: "bandcamp.com",
        mapping: {
          artistMbids: [BIG_THIEF],
          artistNames: ["Big Thief"],
          recordingMbid: NOT,
          releaseGroupMbid: TWO_HANDS_GROUP,
        },
      },
      {
        at: at("2026-12-20T09:30:45Z"),
        artist: "Pale Harbor",
        track: "Lanterns",
      },
    ]);

    await fetchFor();

    const stored = (await fetchedPlays()).map(({ id: _, ...play }) => play);
    const unknown = {
      spotifyTrackUri: null,
      msPlayed: null,
      reasonStart: null,
      reasonEnd: null,
      shuffle: null,
      skipped: null,
      offline: null,
      platform: null,
      connCountry: null,
    };
    expect(stored).toEqual([
      {
        listenerId: "alice",
        kind: "listen",
        source: "listenbrainz",
        musicService: "bandcamp.com",
        listenedAt: at("2026-12-20T09:00:00Z"),
        trackName: "Not",
        artistName: "Big Thief",
        albumName: "Two Hands",
        artistMbids: [BIG_THIEF],
        artistNames: ["Big Thief"],
        recordingMbid: NOT,
        releaseGroupMbid: TWO_HANDS_GROUP,
        ...unknown,
      },
      // Not matched by ListenBrainz, so kept by name
      {
        listenerId: "alice",
        kind: "listen",
        source: "listenbrainz",
        musicService: null,
        listenedAt: at("2026-12-20T09:30:45Z"),
        trackName: "Lanterns",
        artistName: "Pale Harbor",
        albumName: null,
        artistMbids: null,
        artistNames: null,
        recordingMbid: null,
        releaseGroupMbid: null,
        ...unknown,
      },
    ]);
  });

  it("keeps every credited Artist's name, in the order of their MBIDs", async () => {
    listenBrainzListens([
      {
        at: at("2026-12-20T09:04:12Z"),
        artist: "Queen & David Bowie",
        track: "Under Pressure",
        mapping: {
          artistMbids: [QUEEN, DAVID_BOWIE],
          artistNames: ["Queen", "David Bowie"],
          recordingMbid: UNDER_PRESSURE,
          releaseGroupMbid: HOT_SPACE_GROUP,
        },
      },
    ]);

    await fetchFor();

    expect(await fetchedPlays()).toMatchObject([
      {
        artistMbids: [QUEEN, DAVID_BOWIE],
        artistNames: ["Queen", "David Bowie"],
      },
    ]);
  });

  it("gets the release group ListenBrainz left out from the recording's metadata", async () => {
    const metadata = listenBrainzMatches();
    listenBrainzListens([
      {
        at: at("2026-12-20T09:00:00Z"),
        track: "Not",
        mapping: {
          artistMbids: [BIG_THIEF],
          recordingMbid: NOT,
          releaseGroupMbid: TWO_HANDS_GROUP,
        },
      },
      {
        at: at("2026-12-20T09:04:12Z"),
        artist: "Queen & David Bowie",
        track: "Under Pressure",
        mapping: {
          artistMbids: [QUEEN, DAVID_BOWIE],
          recordingMbid: UNDER_PRESSURE,
        },
      },
      { at: at("2026-12-20T09:30:45Z"), track: "Lanterns" },
    ]);

    await fetchFor();

    expect(metadata.recordingRequests).toEqual([[UNDER_PRESSURE]]);
    expect(
      (await fetchedPlays()).map(play => [
        play.trackName,
        play.releaseGroupMbid,
      ]),
    ).toEqual([
      ["Not", TWO_HANDS_GROUP],
      ["Under Pressure", HOT_SPACE_GROUP],
      ["Lanterns", null],
    ]);
  });

  it("asks for no release groups when every matched listen has one", async () => {
    const metadata = listenBrainzMatches();
    listenBrainzListens([
      {
        at: at("2026-12-20T09:00:00Z"),
        track: "Not",
        mapping: {
          artistMbids: [BIG_THIEF],
          recordingMbid: NOT,
          releaseGroupMbid: TWO_HANDS_GROUP,
        },
      },
      { at: at("2026-12-20T09:30:45Z"), track: "Lanterns" },
    ]);

    await fetchFor();

    expect(await fetchedTracks()).toEqual(["Not", "Lanterns"]);
    expect(metadata.recordingRequests).toEqual([]);
  });

  it("asks once for a recording played twice without its release group", async () => {
    const metadata = listenBrainzMatches();
    const underPressure = {
      artist: "Queen & David Bowie",
      track: "Under Pressure",
      mapping: {
        artistMbids: [QUEEN, DAVID_BOWIE],
        recordingMbid: UNDER_PRESSURE,
      },
    };
    listenBrainzListens([
      { ...underPressure, at: at("2026-12-20T09:04:12Z") },
      { ...underPressure, at: at("2026-12-20T10:15:00Z") },
    ]);

    await fetchFor();

    expect(metadata.recordingRequests).toEqual([[UNDER_PRESSURE]]);
    expect((await fetchedPlays()).map(play => play.releaseGroupMbid)).toEqual([
      HOT_SPACE_GROUP,
      HOT_SPACE_GROUP,
    ]);
  });

  it("leaves the release group empty when ListenBrainz has no release for the recording", async () => {
    listenBrainzMatches({ withoutRelease: [UNDER_PRESSURE] });
    listenBrainzListens([
      {
        at: at("2026-12-20T09:04:12Z"),
        track: "Under Pressure",
        mapping: {
          artistMbids: [QUEEN, DAVID_BOWIE],
          recordingMbid: UNDER_PRESSURE,
        },
      },
    ]);

    await fetchFor();

    expect(await fetchedPlays()).toMatchObject([
      { recordingMbid: UNDER_PRESSURE, releaseGroupMbid: null },
    ]);
  });

  it("stores nothing from a page whose release groups ListenBrainz couldn't give", async () => {
    const metadata = listenBrainzMatches({ failRecording: () => true });
    listenBrainzListens([
      {
        at: at("2026-12-20T09:04:12Z"),
        track: "Under Pressure",
        mapping: {
          artistMbids: [QUEEN, DAVID_BOWIE],
          recordingMbid: UNDER_PRESSURE,
        },
      },
    ]);

    await expect(fetchFor()).rejects.toEqual(
      new LoomError("listenbrainz_unavailable"),
    );
    // Not retried while the Listener waits
    expect(metadata.recordingRequests).toHaveLength(1);
    expect(await fetchedPlays()).toEqual([]);
  });

  it("stores a Listen fetched twice once", async () => {
    const listens = [
      { at: at("2026-12-20T09:00:00Z"), track: "Not" },
      { at: at("2026-12-20T09:30:45Z"), track: "Lanterns" },
    ];
    listenBrainzListens(listens);

    expect(await fetchFor()).toEqual({ status: "fetched", added: 2 });
    // The second fetch asks from one second before Lanterns, so gets it again
    expect(
      await fetchFor("alice", new Date(NOW.getTime() + 16 * MINUTE)),
    ).toEqual({ status: "fetched", added: 0 });
    expect(await fetchedTracks()).toEqual(["Not", "Lanterns"]);
  });
});

// Streaming History's last Play started 12:00:00.400 and stopped 12:03:30.400
describe("the Streaming History's period", () => {
  beforeEach(async () => {
    await insertPlay("alice", {
      listenedAt: at("2026-12-20T12:00:00.400Z"),
      msPlayed: 210_000,
    });
  });

  it("drops ListenBrainz's copies of Spotify plays inside it", async () => {
    listenBrainzListens([
      // ListenBrainz stamps Spotify plays when they stopped
      {
        at: at("2026-12-20T12:03:30Z"),
        track: "Lanterns",
        musicService: "spotify.com",
      },
      {
        at: at("2026-12-20T12:00:00Z"),
        track: "Lanterns, live importer",
        musicService: "spotify.com",
      },
      {
        at: at("2026-12-20T12:03:31Z"),
        track: "Next on Spotify",
        musicService: "spotify.com",
      },
    ]);

    await fetchFor();

    expect(await fetchedTracks()).toEqual(["Next on Spotify"]);
  });

  it("asks for no release group of a Spotify copy it drops", async () => {
    const metadata = listenBrainzMatches();
    listenBrainzListens([
      {
        at: at("2026-12-20T12:03:30Z"),
        artist: "Queen & David Bowie",
        track: "Under Pressure",
        musicService: "spotify.com",
        mapping: {
          artistMbids: [QUEEN, DAVID_BOWIE],
          recordingMbid: UNDER_PRESSURE,
        },
      },
    ]);

    await fetchFor();

    expect(await fetchedPlays()).toEqual([]);
    expect(metadata.recordingRequests).toEqual([]);
  });

  it("keeps plays from other players inside it", async () => {
    listenBrainzListens([
      {
        at: at("2026-12-20T12:01:00Z"),
        track: "On Bandcamp",
        musicService: "bandcamp.com",
      },
      { at: at("2026-12-20T12:02:00Z"), track: "On Navidrome" },
    ]);

    await fetchFor();

    expect(await fetchedTracks()).toEqual(["On Bandcamp", "On Navidrome"]);
  });

  it("ends with the last Play even when it's a Skip", async () => {
    await insertPlay("alice", {
      kind: "skip",
      listenedAt: at("2026-12-20T12:10:00Z"),
      msPlayed: 5_000,
    });
    listenBrainzListens([
      {
        at: at("2026-12-20T12:10:05Z"),
        track: "Skipped",
        musicService: "spotify.com",
      },
      {
        at: at("2026-12-20T12:10:06Z"),
        track: "After",
        musicService: "spotify.com",
      },
    ]);

    await fetchFor();

    expect(await fetchedTracks()).toEqual(["After"]);
  });
});

it("keeps Spotify listens when there's no Streaming History", async () => {
  await insertPlay("alice", {
    source: "listenbrainz",
    listenedAt: at("2026-12-20T12:00:00Z"),
    track: "Fetched earlier",
  });
  listenBrainzListens([
    {
      at: at("2026-12-20T12:03:30Z"),
      track: "On Spotify",
      musicService: "spotify.com",
    },
  ]);

  await fetchFor();

  expect(await fetchedTracks()).toEqual(["Fetched earlier", "On Spotify"]);
});

describe("how often it fetches", () => {
  it("doesn't ask ListenBrainz within 15 minutes of the last fetch", async () => {
    await setListensFetchedAt(new Date(NOW.getTime() - 14 * MINUTE));
    const log = listenBrainzListens([]);

    expect(await fetchFor()).toEqual({ status: "recent" });
    expect(log.requests).toEqual([]);
  });

  it("asks again after 15 minutes, and notes when it finished", async () => {
    await setListensFetchedAt(new Date(NOW.getTime() - 16 * MINUTE));
    const log = listenBrainzListens([]);

    expect(await fetchFor()).toEqual({ status: "fetched", added: 0 });
    expect(log.requests).toHaveLength(1);
    expect(await listensFetchedAt()).toEqual(NOW);
  });

  it("doesn't count a failed fetch, so the next one tries again", async () => {
    const earlier = new Date(NOW.getTime() - 16 * MINUTE);
    await setListensFetchedAt(earlier);
    listenBrainzListens([], {
      fail: () => new HttpResponse(null, { status: 503 }),
    });

    await expect(fetchFor()).rejects.toEqual(
      new LoomError("listenbrainz_unavailable"),
    );
    expect(await listensFetchedAt()).toEqual(earlier);
  });
});

describe("without ListenBrainz", () => {
  it("asks nothing when ListenBrainz isn't linked", async () => {
    await insertListener("bob");
    const log = listenBrainzListens([]);

    expect(await fetchFor("bob")).toEqual({ status: "not_connected" });
    expect(log.requests).toEqual([]);
  });

  it("asks nothing when the Connection has no token", async () => {
    await getDb(env)
      .update(connections)
      .set({ accessTokenEnc: null })
      .where(eq(connections.listenerId, "alice"));
    const log = listenBrainzListens([]);

    expect(await fetchFor()).toEqual({ status: "not_connected" });
    expect(log.requests).toEqual([]);
  });
});
