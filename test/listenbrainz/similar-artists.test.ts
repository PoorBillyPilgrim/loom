import { http, HttpResponse, type JsonBodyType } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { similarArtists } from "@/listenbrainz/similar-artists";
import { version } from "../../package.json";
import browserCheck from "../fixtures/listenbrainz/browser-check.html?raw";
import bigThief from "../fixtures/listenbrainz/similar-artists/big-thief.json";
import { network } from "../network";

const SIMILAR_URL = "https://labs.api.listenbrainz.org/similar-artists/json";
const ALGORITHM =
  "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30";
const USER_AGENT = `Loom/${version} ( https://github.com/PoorBillyPilgrim/loom )`;
const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";

// The top 20 in big-thief.json, recorded 2026-12-28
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

let sent: {
  url: URL;
  authorization: string | null;
  userAgent: string | null;
}[];

function similarAnswers(response: () => Response) {
  network.use(
    http.get(SIMILAR_URL, ({ request }) => {
      sent.push({
        url: new URL(request.url),
        authorization: request.headers.get("Authorization"),
        userAgent: request.headers.get("User-Agent"),
      });
      return response();
    }),
  );
}

const answer = (body: JsonBodyType) => () => HttpResponse.json(body);

beforeEach(() => {
  sent = [];
});

describe("Similar artists from ListenBrainz", () => {
  it("are the 20 most similar, by MusicBrainz ID and name", async () => {
    similarAnswers(answer(bigThief));

    const similar = await similarArtists(BIG_THIEF);

    expect(similar.map(artist => artist.name)).toEqual(BIG_THIEF_TOP_20);
    expect(similar[0]).toEqual({
      mbid: "185527bf-c293-4c24-8213-ed98fb8976be",
      name: "Angel Olsen",
    });
  });

  it("are asked for by the Seed's MusicBrainz ID only, without a token", async () => {
    similarAnswers(answer(bigThief));

    await similarArtists(BIG_THIEF);

    expect(sent).toHaveLength(1);
    const { url, authorization, userAgent } = sent[0];
    expect(url.origin + url.pathname).toBe(SIMILAR_URL);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      artist_mbids: BIG_THIEF,
      algorithm: ALGORITHM,
    });
    expect(authorization).toBeNull();
    expect(userAgent).toBe(USER_AGENT);
  });

  it("rank by score, whatever order they come in", async () => {
    similarAnswers(answer([...bigThief].reverse()));

    const similar = await similarArtists(BIG_THIEF);

    expect(similar.map(artist => artist.name)).toEqual(BIG_THIEF_TOP_20);
  });

  it("never include the Seed itself", async () => {
    const withSeed = [
      bigThief[0],
      { ...bigThief[1], artist_mbid: BIG_THIEF, name: "Big Thief" },
      ...bigThief.slice(2),
    ];
    similarAnswers(answer(withSeed));

    const similar = await similarArtists(BIG_THIEF);

    expect(similar.map(artist => artist.mbid)).not.toContain(BIG_THIEF);
    expect(similar.map(artist => artist.name)).toEqual([
      ...BIG_THIEF_TOP_20.filter(name => name !== "Sharon Van Etten"),
      "Waxahatchee",
    ]);
  });

  // e.g. an MBID ListenBrainz has no listening data for
  it("are empty when ListenBrainz has none", async () => {
    similarAnswers(answer([]));

    expect(await similarArtists(BIG_THIEF)).toEqual([]);
  });
});

describe("Similar artists when ListenBrainz can't answer", () => {
  it("say ListenBrainz is busy after a 429", async () => {
    similarAnswers(() => new HttpResponse(null, { status: 429 }));

    await expect(similarArtists(BIG_THIEF)).rejects.toMatchObject({
      code: "listenbrainz_rate_limited",
    });
  });

  it.each([
    ["a 500", () => new HttpResponse(null, { status: 500 })],
    // Not "account not found", which only means something for a Listener's own data
    ["a 404", () => new HttpResponse(null, { status: 404 })],
    ["the browser check", () => HttpResponse.html(browserCheck)],
    [
      "JSON that won't parse",
      () =>
        new HttpResponse("[{", {
          headers: { "Content-Type": "application/json" },
        }),
    ],
    ["an unexpected shape", answer({ payload: [] })],
    ["entries without an MBID", answer([{ name: "Angel Olsen", score: 1 }])],
  ])("say ListenBrainz isn't responding after %s", async (_, response) => {
    similarAnswers(response);

    await expect(similarArtists(BIG_THIEF)).rejects.toMatchObject({
      code: "listenbrainz_unavailable",
    });
  });
});
