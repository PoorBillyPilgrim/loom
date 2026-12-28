import { http, HttpResponse, type JsonBodyType } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { LoomError } from "@/core/errors";
import { createGate, findArtist, type Gate } from "@/musicbrainz/client";
import { version } from "../../package.json";
import bigThief from "../fixtures/musicbrainz/search/big-thief.json";
import nirvana from "../fixtures/musicbrainz/search/nirvana.json";
import sigurRos from "../fixtures/musicbrainz/search/sigur-ros.json";
import { network } from "../network";

const SEARCH_URL = "https://musicbrainz.org/ws/2/artist";
const USER_AGENT = `Loom/${version} ( https://github.com/PoorBillyPilgrim/loom )`;
const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";

let sent: { url: URL; userAgent: string | null }[];
let sleeps: number[];
let gate: Gate;

/** A clock that only moves when Loom sleeps */
function fakeClock() {
  let time = 0;
  return {
    now: () => time,
    sleep: (ms: number) => {
      sleeps.push(ms);
      time += ms;
      return Promise.resolve();
    },
  };
}

/** Answers each search with the next response, repeating the last */
function searchAnswers(...responses: (() => Response)[]) {
  network.use(
    http.get(SEARCH_URL, ({ request }) => {
      sent.push({
        url: new URL(request.url),
        userAgent: request.headers.get("User-Agent"),
      });
      return responses[Math.min(sent.length, responses.length) - 1]();
    }),
  );
}

const found = (fixture: JsonBodyType) => () => HttpResponse.json(fixture);

// How MusicBrainz sheds load, seen live on 2026-12-28
const busy =
  (retryAfter: string | null = "1", status = 503) =>
  () =>
    HttpResponse.json(
      {
        error:
          "The MusicBrainz web server is currently busy. Please try again later.",
      },
      {
        status,
        headers: retryAfter === null ? {} : { "Retry-After": retryAfter },
      },
    );

beforeEach(() => {
  sent = [];
  sleeps = [];
  gate = createGate(fakeClock());
});

describe("Finding an Artist in MusicBrainz", () => {
  it("searches by artist name, as Loom", async () => {
    searchAnswers(found(bigThief));

    await findArtist("Big Thief", { gate });

    expect(sent).toHaveLength(1);
    expect(sent[0].url.origin + sent[0].url.pathname).toBe(SEARCH_URL);
    expect(Object.fromEntries(sent[0].url.searchParams)).toEqual({
      query: 'artist:"Big Thief"',
      fmt: "json",
      limit: "25",
    });
    expect(sent[0].userAgent).toBe(USER_AGENT);
  });

  it("escapes quotes and backslashes in the name", async () => {
    searchAnswers(found({ count: 0, artists: [] }));

    await findArtist('Say "Hi" \\o/', { gate });

    expect(sent.map(({ url }) => url.searchParams.get("query"))).toEqual([
      'artist:"Say \\"Hi\\" \\\\o/"',
    ]);
  });

  it("is the one result with the same name, with MusicBrainz's ID and name", async () => {
    searchAnswers(found(bigThief));

    expect(await findArtist("big thief", { gate })).toEqual({
      mbid: BIG_THIEF,
      name: "Big Thief",
    });
  });

  it("ignores accents", async () => {
    searchAnswers(found(sigurRos));

    expect(await findArtist("Sigur Ros", { gate })).toEqual({
      mbid: "f6f2326f-6b25-4170-b89d-e235b25508e8",
      name: "Sigur Rós",
    });
  });

  // Loom never guesses: MusicBrainz has 8 artists named Nirvana
  it("is null when several results have the same name", async () => {
    searchAnswers(found(nirvana));

    expect(await findArtist("Nirvana", { gate })).toBeNull();
  });

  it("is null when no result has the same name", async () => {
    searchAnswers(found(bigThief));

    expect(await findArtist("Big Thieves", { gate })).toBeNull();
  });

  it("keeps requests at least a second apart", async () => {
    searchAnswers(found(bigThief));

    await findArtist("Big Thief", { gate });
    await findArtist("Big Thief", { gate });

    expect(sent).toHaveLength(2);
    expect(sleeps).toEqual([1000]);
  });
});

describe("Finding an Artist while MusicBrainz is busy", () => {
  it.each([
    ["1", 1000],
    ["2", 2000],
  ])(
    "tries once more after a Retry-After of %s",
    async (retryAfter, waited) => {
      searchAnswers(busy(retryAfter), found(bigThief));

      expect(await findArtist("Big Thief", { gate })).toEqual({
        mbid: BIG_THIEF,
        name: "Big Thief",
      });
      expect(sent).toHaveLength(2);
      expect(sleeps).toEqual([waited]);
    },
  );

  it("is unavailable when it's still busy after one retry", async () => {
    searchAnswers(busy("1"));

    await expect(findArtist("Big Thief", { gate })).rejects.toMatchObject({
      code: "musicbrainz_unavailable",
    });
    expect(sent).toHaveLength(2);
  });

  it.each([
    ["a long Retry-After", busy("30")],
    ["no Retry-After", busy(null)],
    ["a 500", busy(null, 500)],
  ])("is unavailable without retrying after %s", async (_, response) => {
    searchAnswers(response);

    await expect(findArtist("Big Thief", { gate })).rejects.toMatchObject({
      code: "musicbrainz_unavailable",
    });
    expect(sent).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("is unavailable when the request fails", async () => {
    searchAnswers(() => HttpResponse.error());

    await expect(findArtist("Big Thief", { gate })).rejects.toMatchObject({
      code: "musicbrainz_unavailable",
    });
  });

  it("is unavailable when the answer isn't a search result", async () => {
    searchAnswers(found({ error: "Something changed" }));

    await expect(findArtist("Big Thief", { gate })).rejects.toMatchObject({
      code: "musicbrainz_unavailable",
    });
  });

  // A 400 means Loom sent a bad query, which the Listener can't fix
  it("throws a plain error for a 400", async () => {
    searchAnswers(() => HttpResponse.json({ error: "Bad" }, { status: 400 }));

    const error: unknown = await findArtist("Big Thief", { gate }).catch(
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(LoomError);
  });
});
