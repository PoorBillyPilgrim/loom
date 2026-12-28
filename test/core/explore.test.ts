import { env } from "cloudflare:workers";
import { HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import type { LoomContext } from "@/core/context";
import { explore } from "@/core/explore";
import { inbox } from "@/core/inbox";
import { getDb } from "@/db/client";
import { createGate, type Gate } from "@/musicbrainz/client";
import bigThiefSimilar from "../fixtures/listenbrainz/similar-artists/big-thief.json";
import mitskiSimilar from "../fixtures/listenbrainz/similar-artists/mitski.json";
import bigThiefSearch from "../fixtures/musicbrainz/search/big-thief.json";
import nirvanaSearch from "../fixtures/musicbrainz/search/nirvana.json";
import { insertListener } from "../helpers/auth";
import { listenBrainzSimilarArtists } from "../helpers/listenbrainz";
import { musicBrainzSearch } from "../helpers/musicbrainz";
import {
  insertSpotifyConnection,
  spotifyArtistSearch,
  spotifyIdFor,
} from "../helpers/spotify";

const NOW = new Date("2026-11-25T12:00:00Z");
const LATER = new Date("2026-11-25T12:05:00Z");
const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";
const MITSKI = "fa58cf24-0e44-421d-8519-8bf461dcfaa5";

// The top 20 in big-thief.json
const BIG_THIEF_TOP_20 = [
  "Angel Olsen",
  "Sharon Van Etten",
  "Mitski",
  "Phoebe Bridgers",
  "Japanese Breakfast",
  "Alvvays",
  "Beach House",
  "Lucy Dacus",
  "Weyes Blood",
  "Soccer Mommy",
  "Radiohead",
  "Perfume Genius",
  "Car Seat Headrest",
  "Kevin Morby",
  "Whitney",
  "Snail Mail",
  "Father John Misty",
  "Courtney Barnett",
  "Fleet Foxes",
  "Vampire Weekend",
];

// In the top 20 of both big-thief.json and mitski.json
const SHARED_WITH_MITSKI = [
  "Alvvays",
  "Angel Olsen",
  "Beach House",
  "Car Seat Headrest",
  "Courtney Barnett",
  "Japanese Breakfast",
  "Lucy Dacus",
  "Phoebe Bridgers",
  "Sharon Van Etten",
  "Snail Mail",
  "Soccer Mommy",
];

const byName = (a: string, b: string) => a.localeCompare(b);

let gate: Gate;

function context(now = NOW, listenerId = "alice"): LoomContext {
  return { db: getDb(env), env, listenerId, now };
}

/** A clock that only moves when Loom sleeps */
function fakeClock() {
  let time = 0;
  return {
    now: () => time,
    sleep: (ms: number) => {
      time += ms;
      return Promise.resolve();
    },
  };
}

const unavailable = () => new HttpResponse(null, { status: 503 });

beforeEach(async () => {
  gate = createGate(fakeClock());
  // No ListenBrainz Connection: exploring doesn't need one
  await insertListener("alice", NOW);
  await insertSpotifyConnection("alice");
});

describe("Exploring a Seed by name", () => {
  it("adds the 20 most similar artists to the Inbox, each with a ListenBrainz Reason", async () => {
    const musicBrainz = musicBrainzSearch({ "Big Thief": bigThiefSearch });
    const listenBrainz = listenBrainzSimilarArtists({
      [BIG_THIEF]: bigThiefSimilar,
    });
    const spotify = spotifyArtistSearch();

    const exploration = await explore(
      context(),
      { name: "Big Thief" },
      { musicBrainz: gate },
    );

    expect(exploration).toEqual({ seedName: "Big Thief", added: 20 });
    expect(musicBrainz.searches).toEqual(["Big Thief"]);
    expect(listenBrainz.seedMbids).toEqual([BIG_THIEF]);
    expect(spotify.requests.map(r => r.params.q)).toEqual(BIG_THIEF_TOP_20);
    const items = await inbox(context());
    expect(items.map(item => item.name)).toEqual(
      [...BIG_THIEF_TOP_20].sort(byName),
    );
    expect(items[0]).toEqual({
      mbid: "99450990-b24e-4132-bb68-235f8c3e2564",
      name: "Alvvays",
      spotifyId: spotifyIdFor("Alvvays"),
      reasons: [
        {
          source: "listenbrainz",
          seedMbid: BIG_THIEF,
          seedName: "Big Thief",
          addedAt: NOW,
        },
      ],
    });
  });

  it("names the Seed as MusicBrainz does, not as Spotify spelled it", async () => {
    musicBrainzSearch({ "big thief": bigThiefSearch });
    listenBrainzSimilarArtists({ [BIG_THIEF]: bigThiefSimilar });
    spotifyArtistSearch();

    const exploration = await explore(
      context(),
      { name: "big thief" },
      { musicBrainz: gate },
    );

    expect(exploration.seedName).toBe("Big Thief");
    const [item] = await inbox(context());
    expect(item.reasons[0].seedName).toBe("Big Thief");
  });

  it("refuses a Seed MusicBrainz can't name exactly once, without asking ListenBrainz", async () => {
    musicBrainzSearch({ Nirvana: nirvanaSearch });
    const listenBrainz = listenBrainzSimilarArtists({});

    await expect(
      explore(context(), { name: "Nirvana" }, { musicBrainz: gate }),
    ).rejects.toMatchObject({ code: "musicbrainz_no_match" });
    expect(listenBrainz.seedMbids).toEqual([]);
    expect(await inbox(context())).toEqual([]);
  });
});

describe("Exploring a Seed that has a MusicBrainz ID", () => {
  it("asks ListenBrainz by that ID without searching MusicBrainz", async () => {
    const musicBrainz = musicBrainzSearch({});
    const listenBrainz = listenBrainzSimilarArtists({
      [MITSKI]: mitskiSimilar,
    });
    spotifyArtistSearch();

    const exploration = await explore(
      context(),
      { name: "Mitski", mbid: MITSKI },
      { musicBrainz: gate },
    );

    expect(exploration).toEqual({ seedName: "Mitski", added: 20 });
    expect(musicBrainz.searches).toEqual([]);
    expect(listenBrainz.seedMbids).toEqual([MITSKI]);
    const items = await inbox(context());
    expect(items).toHaveLength(20);
    expect(items[0].reasons).toEqual([
      {
        source: "listenbrainz",
        seedMbid: MITSKI,
        seedName: "Mitski",
        addedAt: NOW,
      },
    ]);
  });
});

describe("What an Exploration adds", () => {
  it("adds nothing when ListenBrainz has no similar artists", async () => {
    listenBrainzSimilarArtists({ [BIG_THIEF]: [] });
    const spotify = spotifyArtistSearch();

    const exploration = await explore(
      context(),
      { name: "Big Thief", mbid: BIG_THIEF },
      { musicBrainz: gate },
    );

    expect(exploration).toEqual({ seedName: "Big Thief", added: 0 });
    expect(spotify.requests).toEqual([]);
    expect(await inbox(context())).toEqual([]);
  });

  it("keeps artists Spotify can't confidently match, as Not on Spotify", async () => {
    listenBrainzSimilarArtists({ [BIG_THIEF]: bigThiefSimilar });
    spotifyArtistSearch({ "Angel Olsen": [], Whitney: ["Whitney", "Whitney"] });

    await explore(
      context(),
      { name: "Big Thief", mbid: BIG_THIEF },
      { musicBrainz: gate },
    );

    const spotifyIds = Object.fromEntries(
      (await inbox(context())).map(item => [item.name, item.spotifyId]),
    );
    expect(spotifyIds["Angel Olsen"]).toBeNull();
    expect(spotifyIds.Whitney).toBeNull();
    expect(spotifyIds.Mitski).toBe(spotifyIdFor("Mitski"));
    expect(Object.keys(spotifyIds)).toHaveLength(20);
  });

  it("never recommends the Seed itself", async () => {
    const withSeed = [
      bigThiefSimilar[0],
      { ...bigThiefSimilar[1], artist_mbid: BIG_THIEF, name: "Big Thief" },
      ...bigThiefSimilar.slice(2),
    ];
    listenBrainzSimilarArtists({ [BIG_THIEF]: withSeed });
    spotifyArtistSearch();

    await explore(
      context(),
      { name: "Big Thief", mbid: BIG_THIEF },
      { musicBrainz: gate },
    );

    const mbids = (await inbox(context())).map(item => item.mbid);
    expect(mbids).toHaveLength(20);
    expect(mbids).not.toContain(BIG_THIEF);
  });

  it("adds nothing when repeated, by name or by MusicBrainz ID", async () => {
    musicBrainzSearch({ "Big Thief": bigThiefSearch });
    listenBrainzSimilarArtists({ [BIG_THIEF]: bigThiefSimilar });
    const spotify = spotifyArtistSearch();
    await explore(context(), { name: "Big Thief" }, { musicBrainz: gate });
    const before = await inbox(context());

    const byNameAgain = await explore(
      context(LATER),
      { name: "Big Thief" },
      { musicBrainz: gate },
    );
    const byMbid = await explore(
      context(LATER),
      { name: "Big Thief", mbid: BIG_THIEF },
      { musicBrainz: gate },
    );

    expect(byNameAgain).toEqual({ seedName: "Big Thief", added: 0 });
    expect(byMbid).toEqual({ seedName: "Big Thief", added: 0 });
    expect(await inbox(context())).toEqual(before);
    // Artists already in the Inbox aren't searched on Spotify again
    expect(spotify.requests).toHaveLength(20);
  });

  it("merges an artist two Seeds suggest into one Recommendation with both Reasons", async () => {
    listenBrainzSimilarArtists({
      [BIG_THIEF]: bigThiefSimilar,
      [MITSKI]: mitskiSimilar,
    });
    const spotify = spotifyArtistSearch();
    await explore(
      context(NOW),
      { name: "Big Thief", mbid: BIG_THIEF },
      { musicBrainz: gate },
    );

    const fromMitski = await explore(
      context(LATER),
      { name: "Mitski", mbid: MITSKI },
      { musicBrainz: gate },
    );

    // 11 merged and 9 new
    expect(fromMitski).toEqual({ seedName: "Mitski", added: 20 });
    expect(spotify.requests).toHaveLength(29);
    const items = await inbox(context());
    expect(items).toHaveLength(29);
    expect(items.slice(0, 11).map(item => item.name)).toEqual(
      SHARED_WITH_MITSKI,
    );
    expect(items[0].reasons).toEqual([
      {
        source: "listenbrainz",
        seedMbid: MITSKI,
        seedName: "Mitski",
        addedAt: LATER,
      },
      {
        source: "listenbrainz",
        seedMbid: BIG_THIEF,
        seedName: "Big Thief",
        addedAt: NOW,
      },
    ]);
  });
});

describe("An Exploration that fails", () => {
  it("adds nothing when Spotify stops responding partway", async () => {
    listenBrainzSimilarArtists({ [BIG_THIEF]: bigThiefSimilar });
    spotifyArtistSearch(
      {},
      { fail: call => (call === 4 ? unavailable() : undefined) },
    );

    await expect(
      explore(
        context(),
        { name: "Big Thief", mbid: BIG_THIEF },
        { musicBrainz: gate },
      ),
    ).rejects.toMatchObject({ code: "spotify_unavailable" });
    expect(await inbox(context())).toEqual([]);
  });

  it("says MusicBrainz isn't responding", async () => {
    musicBrainzSearch({}, { answer: unavailable });
    const listenBrainz = listenBrainzSimilarArtists({});

    await expect(
      explore(context(), { name: "Big Thief" }, { musicBrainz: gate }),
    ).rejects.toMatchObject({ code: "musicbrainz_unavailable" });
    expect(listenBrainz.seedMbids).toEqual([]);
  });

  it.each([
    ["busy", 429, "listenbrainz_rate_limited"],
    ["not responding", 503, "listenbrainz_unavailable"],
  ])("says ListenBrainz is %s", async (_, status, code) => {
    listenBrainzSimilarArtists(
      {},
      { answer: () => new HttpResponse(null, { status }) },
    );

    await expect(
      explore(
        context(),
        { name: "Big Thief", mbid: BIG_THIEF },
        { musicBrainz: gate },
      ),
    ).rejects.toMatchObject({ code });
    expect(await inbox(context())).toEqual([]);
  });
});
