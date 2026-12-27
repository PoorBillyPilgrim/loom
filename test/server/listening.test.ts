import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { type } from "arktype";
import { HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { connections, plays } from "@/db/schema";
import { topListsInput } from "@/server/listening";
import {
  fetchListensAsListener,
  listeningSummaryAsListener,
  topListsAsListener,
} from "@/server/listening-as-listener";
import {
  insertListener,
  LOCAL_ORIGIN,
  signedInListener,
} from "../helpers/auth";
import {
  insertListenBrainzConnection,
  listenBrainzListens,
} from "../helpers/listenbrainz";

const MINUTE = 60 * 1000;

let alice: { sessionCookie: string };

function serverFnRequest(name: string, cookie?: string) {
  return new Request(`${LOCAL_ORIGIN}/_serverFn/${name}`, {
    method: name === "fetchListens" ? "POST" : "GET",
    headers: cookie ? { Cookie: cookie } : {},
  });
}

const summaryRequest = (cookie?: string) =>
  serverFnRequest("getListeningSummary", cookie);
const fetchRequest = (cookie?: string) =>
  serverFnRequest("fetchListens", cookie);

async function insertPlay(
  listenerId: string,
  {
    kind = "listen",
    source = "streaming_history",
    listenedAt,
  }: {
    kind?: "listen" | "skip";
    source?: "streaming_history" | "listenbrainz";
    listenedAt: Date;
  },
) {
  await getDb(env).insert(plays).values({
    listenerId,
    kind,
    source,
    listenedAt,
    trackName: "Lanterns",
    artistName: "Pale Harbor",
  });
}

async function setListensFetchedAt(listenerId: string, date: Date) {
  await getDb(env)
    .update(connections)
    .set({ listensFetchedAt: date })
    .where(eq(connections.listenerId, listenerId));
}

beforeEach(async () => {
  alice = await signedInListener("alice");
  await insertListener("bob");
});

describe("listeningSummaryAsListener", () => {
  it("counts the Listener's Listens and says when the newest was", async () => {
    await insertListenBrainzConnection("alice");
    await setListensFetchedAt("alice", new Date("2026-12-21T11:00:00Z"));
    await insertPlay("alice", { listenedAt: new Date("2026-12-01T08:00:00Z") });
    await insertPlay("alice", {
      source: "listenbrainz",
      listenedAt: new Date("2026-12-20T09:00:00Z"),
    });
    // Neither a Skip nor another Listener's Listen counts
    await insertPlay("alice", {
      kind: "skip",
      listenedAt: new Date("2026-12-20T10:00:00Z"),
    });
    await insertPlay("bob", { listenedAt: new Date("2026-12-21T09:00:00Z") });

    expect(
      await listeningSummaryAsListener(summaryRequest(alice.sessionCookie)),
    ).toEqual({
      ok: true,
      value: {
        listens: 2,
        newestListenAt: new Date("2026-12-20T09:00:00Z"),
        fetchedAt: new Date("2026-12-21T11:00:00Z"),
        listenBrainzLinked: true,
      },
    });
  });

  it("has nothing to show before any Listens or ListenBrainz", async () => {
    expect(
      await listeningSummaryAsListener(summaryRequest(alice.sessionCookie)),
    ).toEqual({
      ok: true,
      value: {
        listens: 0,
        newestListenAt: null,
        fetchedAt: null,
        listenBrainzLinked: false,
      },
    });
  });

  // Without a token Loom can't fetch, so the page should ask to link again
  it("says ListenBrainz isn't linked when its Connection has no token", async () => {
    await insertListenBrainzConnection("alice");
    await getDb(env)
      .update(connections)
      .set({ accessTokenEnc: null })
      .where(eq(connections.listenerId, "alice"));

    const result = await listeningSummaryAsListener(
      summaryRequest(alice.sessionCookie),
    );

    expect(result).toMatchObject({
      ok: true,
      value: { listenBrainzLinked: false },
    });
  });

  it("refuses a signed-out visitor", async () => {
    expect(await listeningSummaryAsListener(summaryRequest())).toEqual({
      ok: false,
      error: "not_signed_in",
    });
  });
});

describe("fetchListensAsListener", () => {
  it("fetches the Listener's new Listens and says how many it added", async () => {
    await insertListenBrainzConnection("alice");
    await insertListenBrainzConnection("bob");
    const log = listenBrainzListens([
      { at: new Date("2026-12-20T09:00:00Z"), track: "Not" },
      { at: new Date("2026-12-20T09:30:45Z"), track: "Lanterns" },
    ]);

    expect(
      await fetchListensAsListener(fetchRequest(alice.sessionCookie)),
    ).toEqual({ ok: true, value: { status: "fetched", added: 2 } });
    expect(log.requests.map(request => request.user)).toEqual(["lb-alice"]);
    expect(
      await listeningSummaryAsListener(summaryRequest(alice.sessionCookie)),
    ).toMatchObject({
      ok: true,
      value: {
        listens: 2,
        newestListenAt: new Date("2026-12-20T09:30:45Z"),
      },
    });
  });

  it("says it fetched recently, without asking ListenBrainz", async () => {
    await insertListenBrainzConnection("alice");
    await setListensFetchedAt("alice", new Date(Date.now() - 5 * MINUTE));
    const log = listenBrainzListens([
      { at: new Date("2026-12-20T09:00:00Z"), track: "Not" },
    ]);

    expect(
      await fetchListensAsListener(fetchRequest(alice.sessionCookie)),
    ).toEqual({ ok: true, value: { status: "recent" } });
    expect(log.requests).toEqual([]);
  });

  it("passes on what went wrong at ListenBrainz", async () => {
    await insertListenBrainzConnection("alice");
    listenBrainzListens([], {
      fail: () => new HttpResponse(null, { status: 429 }),
    });

    expect(
      await fetchListensAsListener(fetchRequest(alice.sessionCookie)),
    ).toEqual({ ok: false, error: "listenbrainz_rate_limited" });
  });

  it("says when ListenBrainz isn't linked", async () => {
    expect(
      await fetchListensAsListener(fetchRequest(alice.sessionCookie)),
    ).toEqual({ ok: true, value: { status: "not_connected" } });
  });

  it("refuses a signed-out visitor", async () => {
    expect(await fetchListensAsListener(fetchRequest())).toEqual({
      ok: false,
      error: "not_signed_in",
    });
  });
});

describe("topListsAsListener", () => {
  const ALL_TIME = { range: "all_time", timeZone: "America/Denver" } as const;
  const topListsRequest = (cookie?: string) =>
    serverFnRequest("getTopLists", cookie);

  async function listen(listenerId: string, artist: string, at: string) {
    await getDb(env)
      .insert(plays)
      .values({
        listenerId,
        kind: "listen",
        source: "listenbrainz",
        listenedAt: new Date(at),
        trackName: "Lanterns",
        artistName: artist,
        albumName: "Low Tide Hymns",
      });
  }

  it("shows the signed-in Listener their own Top Lists", async () => {
    await listen("alice", "Pale Harbor", "2026-12-20T09:00:00Z");
    await listen("alice", "Pale Harbor", "2026-12-21T09:00:00Z");
    await listen("bob", "Big Thief", "2026-12-21T10:00:00Z");

    expect(
      await topListsAsListener(topListsRequest(alice.sessionCookie), ALL_TIME),
    ).toEqual({
      ok: true,
      value: {
        artists: [
          {
            key: "name:paleharbor",
            name: "Pale Harbor",
            artist: null,
            listens: 2,
            mbid: null,
          },
        ],
        albums: [
          {
            key: "name:paleharbor/lowtidehymns",
            name: "Low Tide Hymns",
            artist: "Pale Harbor",
            listens: 2,
            mbid: null,
          },
        ],
        tracks: [
          {
            key: "name:paleharbor/lanterns",
            name: "Lanterns",
            artist: "Pale Harbor",
            listens: 2,
            mbid: null,
          },
        ],
      },
    });
  });

  it("refuses a signed-out visitor", async () => {
    expect(await topListsAsListener(topListsRequest(), ALL_TIME)).toEqual({
      ok: false,
      error: "not_signed_in",
    });
  });
});

describe("What the Listening page can send for Top Lists", () => {
  it("takes a Range and the browser's time zone", () => {
    const input = { range: "this_week", timeZone: "America/Denver" };

    expect(topListsInput(input)).toEqual(input);
  });

  it.each([
    { range: "last_month", timeZone: "America/Denver" },
    { range: "this_week", timeZone: "Mars/Olympus_Mons" },
    { range: "this_week" },
  ])("refuses %j", input => {
    expect(topListsInput(input)).toBeInstanceOf(type.errors);
  });
});
