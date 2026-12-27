import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoomError } from "@/core/errors";
import { createPacer, type Pacer } from "@/listenbrainz/client";
import {
  lookUpRecordings,
  recordingDetails,
  type NamePair,
} from "@/listenbrainz/metadata";
import { version } from "../../package.json";
import browserCheck from "../fixtures/listenbrainz/browser-check.html?raw";
import lookup from "../fixtures/listenbrainz/metadata/lookup.json";
import recording from "../fixtures/listenbrainz/metadata/recording.json";
import { network } from "../network";

const LOOKUP_URL = "https://api.listenbrainz.org/1/metadata/lookup/";
const RECORDING_URL = "https://api.listenbrainz.org/1/metadata/recording/";
const USER_AGENT = `Loom/${version} ( https://github.com/PoorBillyPilgrim/loom )`;
const TOKEN = "6f1d2c3b-0a9e-4b8d-9c7f-1e2d3c4b5a69";

// The songs sent when lookup.json was recorded, in order
const PAIRS: NamePair[] = [
  { artistName: "Big Thief", trackName: "Not" },
  { artistName: "Radiohead", trackName: "Creep" },
  { artistName: "Queen & David Bowie", trackName: "Under Pressure" },
  { artistName: "Sigur Rós", trackName: "Hoppípolla" },
  { artistName: "Beyoncé", trackName: "Halo" },
  { artistName: "Mitski", trackName: "Nobody" },
  { artistName: "Phoebe Bridgers", trackName: "Motion Sickness" },
  { artistName: "Fleetwood Mac", trackName: "Dreams - 2004 Remaster" },
  { artistName: "Pale Harbor", trackName: "Lanterns" },
];

const QUEEN = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
const DAVID_BOWIE = "5441c29d-3602-4898-b1a1-b77fa23b8e50";
const UNDER_PRESSURE = "32c7e292-14f1-4080-bddf-ef852e0a4c59";
const HOT_SPACE_GROUP = "3918b90b-340e-3779-9d7e-ba1593653498";
const NOT = "d7a83b9e-3623-4a2f-8a19-715a8ae374a5";
const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";
const TWO_HANDS_GROUP = "7b95343d-835d-474c-bba0-0025462b36c5";

type SentRequest = {
  method: string;
  url: URL;
  authorization: string | null;
  userAgent: string | null;
  body: unknown;
};

let sent: SentRequest[];
let sleeps: number[];
let pacer: Pacer;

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

type SeenRequest = Pick<Request, "method" | "url" | "headers" | "json">;

async function record(request: SeenRequest) {
  sent.push({
    method: request.method,
    url: new URL(request.url),
    authorization: request.headers.get("Authorization"),
    userAgent: request.headers.get("User-Agent"),
    body: request.method === "POST" ? await request.json() : null,
  });
}

/** Answers each lookup with the next response, repeating the last */
function lookupAnswers(...responses: (() => Response)[]) {
  let i = 0;
  network.use(
    http.post(LOOKUP_URL, async ({ request }) => {
      await record(request);
      const respond = responses[Math.min(i, responses.length - 1)];
      i += 1;
      return respond();
    }),
  );
}

function recordingAnswers(respond: () => Response) {
  network.use(
    http.get(RECORDING_URL, async ({ request }) => {
      await record(request);
      return respond();
    }),
  );
}

const recorded = () => HttpResponse.json(lookup);

function rateLimited(headers: Record<string, string> = {}) {
  return () =>
    HttpResponse.json(
      { code: 429, error: "Too many requests" },
      { status: 429, headers: { "X-RateLimit-Remaining": "0", ...headers } },
    );
}

beforeEach(() => {
  sent = [];
  sleeps = [];
  pacer = createPacer(fakeClock());
});

describe("lookUpRecordings", () => {
  it("sends only artist and track names, with the token", async () => {
    lookupAnswers(recorded);

    await lookUpRecordings(PAIRS, TOKEN, pacer);

    expect(sent).toHaveLength(1);
    expect(sent[0].authorization).toBe(`Token ${TOKEN}`);
    expect(sent[0].userAgent).toBe(USER_AGENT);
    // No release_name key at all: ListenBrainz fails the batch on a null one
    expect(sent[0].body).toStrictEqual({
      recordings: PAIRS.map(pair => ({
        artist_name: pair.artistName,
        recording_name: pair.trackName,
      })),
    });
  });

  it("answers each pair in order, with every credited artist", async () => {
    lookupAnswers(recorded);

    const matches = await lookUpRecordings(PAIRS, TOKEN, pacer);

    expect(matches).toHaveLength(PAIRS.length);
    expect(matches[0]).toEqual({
      artistMbids: ["9f81247f-7f57-42f3-a8ba-75bef554e591"],
      recordingMbid: NOT,
    });
    expect(matches[2]).toEqual({
      artistMbids: [QUEEN, DAVID_BOWIE],
      recordingMbid: UNDER_PRESSURE,
    });
    expect(matches[7]).toBeNull();
    expect(matches[8]).toBeNull();
  });

  it("matches answers to pairs by index, not position", async () => {
    lookupAnswers(() => HttpResponse.json([...lookup].reverse()));

    const matches = await lookUpRecordings(PAIRS, TOKEN, pacer);

    expect(matches[0]?.recordingMbid).toBe(NOT);
    expect(matches[2]?.recordingMbid).toBe(UNDER_PRESSURE);
    expect(matches[8]).toBeNull();
  });

  it("sends nothing for no pairs", async () => {
    lookupAnswers(recorded);

    expect(await lookUpRecordings([], TOKEN, pacer)).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it("refuses more than 50 pairs without a request", async () => {
    lookupAnswers(recorded);
    const pairs = Array.from({ length: 51 }, (_, i) => ({
      artistName: "Pale Harbor",
      trackName: `Track ${i}`,
    }));

    await expect(lookUpRecordings(pairs, TOKEN, pacer)).rejects.toThrow();
    expect(sent).toHaveLength(0);
  });
});

describe("recordingDetails", () => {
  it("reads each recording's canonical release group", async () => {
    recordingAnswers(() => HttpResponse.json(recording));

    const details = await recordingDetails([UNDER_PRESSURE, NOT], pacer);

    expect(sent).toHaveLength(1);
    expect(sent[0].url.searchParams.get("recording_mbids")).toBe(
      `${UNDER_PRESSURE},${NOT}`,
    );
    expect(sent[0].url.searchParams.get("inc")).toBe("artist release");
    // This endpoint needs no token, so it isn't sent
    expect(sent[0].authorization).toBeNull();
    expect(details.get(UNDER_PRESSURE)?.releaseGroupMbid).toBe(HOT_SPACE_GROUP);
    expect(details.get(NOT)?.releaseGroupMbid).toBe(TWO_HANDS_GROUP);
  });

  it("reads each recording's credited Artists, in credit order", async () => {
    recordingAnswers(() => HttpResponse.json(recording));

    const details = await recordingDetails([UNDER_PRESSURE, NOT], pacer);

    expect(details.get(UNDER_PRESSURE)?.artists).toEqual([
      { mbid: QUEEN, name: "Queen" },
      { mbid: DAVID_BOWIE, name: "David Bowie" },
    ]);
    expect(details.get(NOT)?.artists).toEqual([
      { mbid: BIG_THIEF, name: "Big Thief" },
    ]);
  });

  // Listens carry each Artist's name as credited, so Streaming History should too
  it("names each Artist as the credit spells them", async () => {
    const underPressure = recording[UNDER_PRESSURE];
    recordingAnswers(() =>
      HttpResponse.json({
        [UNDER_PRESSURE]: {
          ...underPressure,
          artist: { ...underPressure.artist, name: "Queen & Bowie" },
        },
      }),
    );

    const details = await recordingDetails([UNDER_PRESSURE], pacer);

    expect(details.get(UNDER_PRESSURE)?.artists).toEqual([
      { mbid: QUEEN, name: "Queen" },
      { mbid: DAVID_BOWIE, name: "Bowie" },
    ]);
  });

  // Names are only nice to have, so a changed answer mustn't fail matching
  it.each([
    ["no artist", undefined],
    [
      "no whole credit",
      { artists: [{ artist_mbid: QUEEN, name: "Queen", join_phrase: "" }] },
    ],
    [
      "an Artist without a join phrase",
      { name: "Queen", artists: [{ artist_mbid: QUEEN, name: "Queen" }] },
    ],
    ["artists that aren't a list", { name: "Queen", artists: "Queen" }],
    ["an Artist without a name", { artists: [{ artist_mbid: QUEEN }] }],
  ])("gives no Artists to a recording answered with %s", async (_, artist) => {
    recordingAnswers(() =>
      HttpResponse.json({
        [UNDER_PRESSURE]: { ...recording[UNDER_PRESSURE], artist },
      }),
    );

    const details = await recordingDetails([UNDER_PRESSURE], pacer);

    expect(details.get(UNDER_PRESSURE)).toEqual({
      releaseGroupMbid: HOT_SPACE_GROUP,
      artists: [],
    });
  });

  it("gives no release group to a recording ListenBrainz has no release for", async () => {
    recordingAnswers(() =>
      HttpResponse.json({
        [NOT]: recording[NOT],
        [UNDER_PRESSURE]: { recording: { name: "Under Pressure" } },
      }),
    );

    const details = await recordingDetails([UNDER_PRESSURE, NOT], pacer);

    expect(details.get(UNDER_PRESSURE)?.releaseGroupMbid).toBeNull();
    expect(details.get(NOT)?.releaseGroupMbid).toBe(TWO_HANDS_GROUP);
  });

  // ListenBrainz answers 502 to a longer URL: 100 MBIDs is 3,947 bytes, 95 is 3,759 (checked 2026-12-26)
  it("asks for 50 recordings at a time, in a URL ListenBrainz's server takes", async () => {
    const mbids = Array.from(
      { length: 250 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    network.use(
      http.get(RECORDING_URL, async ({ request }) => {
        await record(request);
        const asked =
          new URL(request.url).searchParams
            .get("recording_mbids")
            ?.split(",") ?? [];
        return HttpResponse.json(
          Object.fromEntries(
            asked.map(mbid => [
              mbid,
              { release: { release_group_mbid: `group-${mbid}` } },
            ]),
          ),
        );
      }),
    );

    const details = await recordingDetails(mbids, pacer);

    expect(
      sent.map(
        request =>
          request.url.searchParams.get("recording_mbids")?.split(",").length,
      ),
    ).toEqual([50, 50, 50, 50, 50]);
    for (const request of sent) {
      expect(
        (request.url.pathname + request.url.search).length,
      ).toBeLessThanOrEqual(3759);
    }
    expect(details.size).toBe(250);
    expect(details.get(mbids[0])?.releaseGroupMbid).toBe(`group-${mbids[0]}`);
    expect(details.get(mbids[249])?.releaseGroupMbid).toBe(
      `group-${mbids[249]}`,
    );
  });

  it("sends nothing for no recordings", async () => {
    recordingAnswers(() => HttpResponse.json(recording));

    expect((await recordingDetails([], pacer)).size).toBe(0);
    expect(sent).toHaveLength(0);
  });
});

describe("pacing", () => {
  it("keeps requests a second apart, starting with the first", async () => {
    lookupAnswers(recorded);
    recordingAnswers(() => HttpResponse.json(recording));

    await lookUpRecordings(PAIRS, TOKEN, pacer);
    await recordingDetails([NOT], pacer);

    expect(sent).toHaveLength(2);
    expect(sleeps).toEqual([1000, 1000]);
  });

  it("waits for the window to reset when none are left", async () => {
    lookupAnswers(() =>
      HttpResponse.json(lookup, {
        headers: { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset-In": "7" },
      }),
    );
    recordingAnswers(() => HttpResponse.json(recording));

    await lookUpRecordings(PAIRS, TOKEN, pacer);
    await recordingDetails([NOT], pacer);

    expect(sleeps).toEqual([1000, 7000]);
  });

  it("waits out a 429 and carries on", async () => {
    lookupAnswers(rateLimited({ "X-RateLimit-Reset-In": "5" }), recorded);

    const matches = await lookUpRecordings(PAIRS, TOKEN, pacer);

    expect(sent).toHaveLength(2);
    expect(sleeps).toEqual([1000, 5000]);
    expect(matches[2]?.recordingMbid).toBe(UNDER_PRESSURE);
  });

  it("waits 10 seconds after a 429 that doesn't say how long", async () => {
    lookupAnswers(rateLimited(), recorded);

    await lookUpRecordings(PAIRS, TOKEN, pacer);

    expect(sleeps).toEqual([1000, 10_000]);
  });

  it("gives up after a fourth 429 in a row", async () => {
    lookupAnswers(rateLimited({ "X-RateLimit-Reset-In": "5" }));

    await expect(lookUpRecordings(PAIRS, TOKEN, pacer)).rejects.toEqual(
      new LoomError("listenbrainz_rate_limited"),
    );
    expect(sent).toHaveLength(4);
  });
});

const PASSING_FAILURES: [string, () => Response, string][] = [
  ["a 5xx", () => new HttpResponse(null, { status: 503 }), "503"],
  [
    "the browser check",
    () =>
      new HttpResponse(browserCheck, {
        headers: { "Content-Type": "text/html" },
      }),
    "text/html",
  ],
  ["a failed request", () => HttpResponse.error(), "no response"],
];

describe("failures", () => {
  let warnings: string[];

  beforeEach(() => {
    warnings = [];
    vi.spyOn(console, "warn").mockImplementation((message: string) => {
      warnings.push(message);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(PASSING_FAILURES)(
    "tries again after %s and carries on when ListenBrainz answers",
    async (_, respond) => {
      lookupAnswers(respond, recorded);

      const answer = lookUpRecordings(PAIRS, TOKEN, pacer);

      await expect(answer).resolves.toHaveLength(PAIRS.length);
      expect((await answer)[2]?.recordingMbid).toBe(UNDER_PRESSURE);
      expect(sent).toHaveLength(2);
      expect(sleeps).toEqual([1000, 5000]);
    },
  );

  it.each(PASSING_FAILURES)(
    "gives up after %s 3 more times, waiting longer each time",
    async (_, respond) => {
      lookupAnswers(respond);

      await expect(lookUpRecordings(PAIRS, TOKEN, pacer)).rejects.toEqual(
        new LoomError("listenbrainz_unavailable"),
      );
      expect(sent).toHaveLength(4);
      expect(sleeps).toEqual([1000, 5000, 15_000, 45_000]);
    },
  );

  it.each(PASSING_FAILURES)(
    "logs what came back for %s, once per try",
    async (_, respond, cause) => {
      lookupAnswers(respond);

      await lookUpRecordings(PAIRS, TOKEN, pacer).catch(() => {});

      expect(warnings.length).toBeGreaterThan(0);
      expect(warnings).toHaveLength(sent.length);
      for (const warning of warnings) {
        expect(warning).toContain("POST /1/metadata/lookup/");
        expect(warning).toContain(cause);
      }
    },
  );

  it("treats a 401 as a token ListenBrainz no longer accepts", async () => {
    lookupAnswers(
      () =>
        new HttpResponse(
          JSON.stringify({ code: 401, error: "Invalid token" }),
          {
            status: 401,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    await expect(lookUpRecordings(PAIRS, TOKEN, pacer)).rejects.toEqual(
      new LoomError("listenbrainz_token_invalid"),
    );
  });
});
