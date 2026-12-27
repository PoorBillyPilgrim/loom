import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { LoomError } from "@/core/errors";
import { createPacer, type Pacer } from "@/listenbrainz/client";
import { listensPage } from "@/listenbrainz/listens";
import { version } from "../../package.json";
import browserCheck from "../fixtures/listenbrainz/browser-check.html?raw";
import page from "../fixtures/listenbrainz/listens/page.json";
import { network } from "../network";

const LISTENS_URL = "https://api.listenbrainz.org/1/user/:user/listens";
const USER_AGENT = `Loom/${version} ( https://github.com/PoorBillyPilgrim/loom )`;
const TOKEN = "6f1d2c3b-0a9e-4b8d-9c7f-1e2d3c4b5a69";
const MIN_TS = 1797757199;
const ALICE = { username: "lb-alice", token: TOKEN };

const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";
const NOT = "d7a83b9e-3623-4a2f-8a19-715a8ae374a5";
const TWO_HANDS_GROUP = "7b95343d-835d-474c-bba0-0025462b36c5";
const QUEEN = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
const DAVID_BOWIE = "5441c29d-3602-4898-b1a1-b77fa23b8e50";
const UNDER_PRESSURE = "32c7e292-14f1-4080-bddf-ef852e0a4c59";

type SentRequest = {
  url: URL;
  authorization: string | null;
  userAgent: string | null;
};

let sent: SentRequest[];
let pacer: Pacer;

// Waits don't need to pass in tests
const instantClock = { now: () => 0, sleep: () => Promise.resolve() };

function listensAnswer(respond: () => Response) {
  network.use(
    http.get(LISTENS_URL, ({ request }) => {
      sent.push({
        url: new URL(request.url),
        authorization: request.headers.get("Authorization"),
        userAgent: request.headers.get("User-Agent"),
      });
      return respond();
    }),
  );
}

const status = (code: number) => () =>
  HttpResponse.json({ code, error: "error" }, { status: code });

/** Under Pressure from the recorded page, with its mapping's artists replaced. undefined leaves the key out */
function answerUnderPressure(artists: unknown) {
  const listen = page.payload.listens[1];
  const { mbid_mapping: mapping } = listen.track_metadata;
  listensAnswer(() =>
    HttpResponse.json({
      payload: {
        ...page.payload,
        count: 1,
        listens: [
          {
            ...listen,
            track_metadata: {
              ...listen.track_metadata,
              mbid_mapping: { ...mapping, artists },
            },
          },
        ],
      },
    }),
  );
}

beforeEach(() => {
  sent = [];
  pacer = createPacer(instantClock);
});

describe("listensPage", () => {
  it("asks for 1,000 listens after min_ts, with the token", async () => {
    listensAnswer(() => HttpResponse.json(page));

    await listensPage(ALICE, MIN_TS, pacer);

    expect(sent).toHaveLength(1);
    expect(sent[0].url.pathname).toBe("/1/user/lb-alice/listens");
    expect(Object.fromEntries(sent[0].url.searchParams)).toEqual({
      min_ts: String(MIN_TS),
      count: "1000",
    });
    expect(sent[0].authorization).toBe(`Token ${TOKEN}`);
    expect(sent[0].userAgent).toBe(USER_AGENT);
  });

  it("escapes the username in the path", async () => {
    listensAnswer(() => HttpResponse.json(page));

    await listensPage({ username: "lb alice/2", token: TOKEN }, MIN_TS, pacer);

    expect(sent).toHaveLength(1);
    expect(sent[0].url.pathname).toBe("/1/user/lb%20alice%2F2/listens");
  });

  it("reads each listen's names, album, MBIDs and where ListenBrainz got it", async () => {
    listensAnswer(() => HttpResponse.json(page));

    const listens = await listensPage(ALICE, MIN_TS, pacer);

    expect(listens).toEqual([
      // Not matched, from a player that sends no music service
      {
        listenedAt: new Date("2026-12-20T09:30:45Z"),
        artistName: "Pale Harbor",
        trackName: "Lanterns",
        albumName: "Low Tide Hymns",
        musicService: null,
        artistMbids: null,
        artistNames: null,
        recordingMbid: null,
        releaseGroupMbid: null,
      },
      // Matched, but ListenBrainz gave no release group
      {
        listenedAt: new Date("2026-12-20T09:04:12Z"),
        artistName: "Queen & David Bowie",
        trackName: "Under Pressure",
        albumName: "Hot Space",
        musicService: "spotify.com",
        artistMbids: [QUEEN, DAVID_BOWIE],
        artistNames: ["Queen", "David Bowie"],
        recordingMbid: UNDER_PRESSURE,
        releaseGroupMbid: null,
      },
      {
        listenedAt: new Date("2026-12-20T09:00:00Z"),
        artistName: "Big Thief",
        trackName: "Not",
        albumName: "Two Hands",
        musicService: "bandcamp.com",
        artistMbids: [BIG_THIEF],
        artistNames: ["Big Thief"],
        recordingMbid: NOT,
        releaseGroupMbid: TWO_HANDS_GROUP,
      },
    ]);
  });

  it("leaves the album empty when the player sent none", async () => {
    const [listen] = page.payload.listens;
    // JSON leaves out undefined, so the answer has no release_name key
    const noAlbum = { ...listen.track_metadata, release_name: undefined };
    listensAnswer(() =>
      HttpResponse.json({
        payload: {
          ...page.payload,
          count: 1,
          listens: [{ ...listen, track_metadata: noAlbum }],
        },
      }),
    );

    const listens = await listensPage(ALICE, MIN_TS, pacer);

    expect(listens).toMatchObject([{ trackName: "Lanterns", albumName: null }]);
  });

  it("reads null optional fields as missing", async () => {
    const [listen] = page.payload.listens;
    listensAnswer(() =>
      HttpResponse.json({
        payload: {
          ...page.payload,
          count: 2,
          listens: [
            {
              ...listen,
              track_metadata: {
                artist_name: "Big Thief",
                track_name: "Not",
                release_name: null,
                additional_info: null,
                mbid_mapping: {
                  recording_mbid: NOT,
                  artist_mbids: null,
                  artists: null,
                  release_group_mbid: null,
                },
              },
            },
            {
              ...listen,
              track_metadata: { ...listen.track_metadata, mbid_mapping: null },
            },
          ],
        },
      }),
    );

    await expect(listensPage(ALICE, MIN_TS, pacer)).resolves.toEqual([
      {
        listenedAt: new Date("2026-12-20T09:30:45Z"),
        artistName: "Big Thief",
        trackName: "Not",
        albumName: null,
        musicService: null,
        artistMbids: null,
        artistNames: null,
        recordingMbid: NOT,
        releaseGroupMbid: null,
      },
      {
        listenedAt: new Date("2026-12-20T09:30:45Z"),
        artistName: "Pale Harbor",
        trackName: "Lanterns",
        albumName: "Low Tide Hymns",
        musicService: null,
        artistMbids: null,
        artistNames: null,
        recordingMbid: null,
        releaseGroupMbid: null,
      },
    ]);
  });

  it("matches each Artist's name to their MBID, not their place in the list", async () => {
    answerUnderPressure([
      { artist_credit_name: "David Bowie", artist_mbid: DAVID_BOWIE },
      { artist_credit_name: "Queen", artist_mbid: QUEEN },
    ]);

    const [listen] = await listensPage(ALICE, MIN_TS, pacer);

    expect(listen).toMatchObject({
      artistMbids: [QUEEN, DAVID_BOWIE],
      artistNames: ["Queen", "David Bowie"],
    });
  });

  it("leaves names out when ListenBrainz sends no artists", async () => {
    answerUnderPressure(undefined);

    const [listen] = await listensPage(ALICE, MIN_TS, pacer);

    expect(listen).toMatchObject({
      artistMbids: [QUEEN, DAVID_BOWIE],
      artistNames: null,
    });
  });

  // A partial list would put names against the wrong MBIDs
  it("leaves names out when a credited Artist has none", async () => {
    answerUnderPressure([{ artist_credit_name: "Queen", artist_mbid: QUEEN }]);

    const [listen] = await listensPage(ALICE, MIN_TS, pacer);

    expect(listen).toMatchObject({
      artistMbids: [QUEEN, DAVID_BOWIE],
      artistNames: null,
    });
  });

  // Rejecting the page would fail every later fetch from the same min_ts, and names are only nice to have
  it.each([
    ["an Artist without a name", [{ artist_mbid: QUEEN }]],
    ["a name that isn't text", [{ artist_mbid: QUEEN, artist_credit_name: 7 }]],
    ["artists that aren't a list", "Queen"],
  ])(
    "reads the listen without names when ListenBrainz sends %s",
    async (_, artists) => {
      answerUnderPressure(artists);

      await expect(listensPage(ALICE, MIN_TS, pacer)).resolves.toMatchObject([
        { artistMbids: [QUEEN, DAVID_BOWIE], artistNames: null },
      ]);
    },
  );

  it("answers no listens with an empty page", async () => {
    listensAnswer(() =>
      HttpResponse.json({
        payload: { ...page.payload, count: 0, listens: [] },
      }),
    );

    expect(await listensPage(ALICE, MIN_TS, pacer)).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  // An empty page would end the fetch as if Loom were up to date
  it("fails on an answer without listens rather than reading it as none", async () => {
    listensAnswer(() => HttpResponse.json({ payload: { count: 0 } }));

    await expect(listensPage(ALICE, MIN_TS, pacer)).rejects.toEqual(
      new LoomError("listenbrainz_unavailable"),
    );
  });

  // The Listener is waiting on the page, so nothing is retried
  it("stops at the first 429 as busy", async () => {
    listensAnswer(status(429));

    await expect(listensPage(ALICE, MIN_TS, pacer)).rejects.toEqual(
      new LoomError("listenbrainz_rate_limited"),
    );
    expect(sent).toHaveLength(1);
  });

  it("stops at the first 503 as not responding", async () => {
    listensAnswer(status(503));

    await expect(listensPage(ALICE, MIN_TS, pacer)).rejects.toEqual(
      new LoomError("listenbrainz_unavailable"),
    );
    expect(sent).toHaveLength(1);
  });

  it("stops at the browser check as not responding", async () => {
    listensAnswer(
      () =>
        new HttpResponse(browserCheck, {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    );

    await expect(listensPage(ALICE, MIN_TS, pacer)).rejects.toEqual(
      new LoomError("listenbrainz_unavailable"),
    );
    expect(sent).toHaveLength(1);
  });

  it("reads a 404 as the account being gone", async () => {
    listensAnswer(status(404));

    await expect(listensPage(ALICE, MIN_TS, pacer)).rejects.toEqual(
      new LoomError("listenbrainz_account_not_found"),
    );
  });
});
