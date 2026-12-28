import { env } from "cloudflare:workers";
import { HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import type { LoomContext } from "@/core/context";
import { explore } from "@/core/explore";
import { inbox } from "@/core/inbox";
import { dismiss, keep, notSentToSpotify, retrySending } from "@/core/triage";
import { getDb } from "@/db/client";
import { insertListener } from "../helpers/auth";
import {
  listenBrainzSimilarArtists,
  mbidFor,
  similarTo,
} from "../helpers/listenbrainz";
import {
  insertSpotifyConnection,
  spotifyArtistSearch,
  spotifyIdFor,
  spotifyLibrary,
} from "../helpers/spotify";

const AT_1 = new Date("2026-11-25T12:00:00Z");
const AT_2 = new Date("2026-11-25T13:00:00Z");

const SEED_A = mbidFor("Seed A");
const SEED_B = mbidFor("Seed B");
const SEED_C = mbidFor("Seed C");

function context(listenerId: string, now = AT_1): LoomContext {
  return { db: getDb(env), env, listenerId, now };
}

function exploreAs(listenerId: string, seedName: string, now = AT_1) {
  return explore(context(listenerId, now), {
    name: seedName,
    mbid: mbidFor(seedName),
  });
}

const names = async (listenerId: string) =>
  (await inbox(context(listenerId))).map(item => item.name);

const notSent = async (listenerId: string) =>
  (await notSentToSpotify(context(listenerId))).map(item => item.name);

const artistUri = (name: string) => `spotify:artist:${spotifyIdFor(name)}`;

const answer = (status: number) => () =>
  HttpResponse.json({ error: { status, message: "…" } }, { status });

beforeEach(async () => {
  for (const listener of ["alice", "bob"]) {
    await insertListener(listener, AT_1);
    // Valid past every Exploration below, so Spotify's token is never renewed
    await insertSpotifyConnection(listener, {
      accessTokenExpiresAt: new Date("2026-11-26T00:00:00Z"),
    });
  }
  listenBrainzSimilarArtists({
    [SEED_A]: similarTo(SEED_A, "Xiu Xiu", "Yo La Tengo"),
    [SEED_B]: similarTo(SEED_B, "Yo La Tengo", "Zola Jesus"),
    [SEED_C]: similarTo(SEED_C, "Wilco"),
  });
  spotifyArtistSearch();
});

describe("Dismiss", () => {
  it("takes the Recommendation out of the Inbox and leaves the others", async () => {
    await exploreAs("alice", "Seed A");

    await dismiss(context("alice"), mbidFor("Xiu Xiu"));

    expect(await names("alice")).toEqual(["Yo La Tengo"]);
  });

  it("is harmless when repeated", async () => {
    await exploreAs("alice", "Seed A");

    await dismiss(context("alice"), mbidFor("Xiu Xiu"));
    await dismiss(context("alice"), mbidFor("Xiu Xiu"));

    expect(await names("alice")).toEqual(["Yo La Tengo"]);
  });

  it("keeps a Dismissed Artist out when another Seed suggests them, without a new Reason", async () => {
    await exploreAs("alice", "Seed A", AT_1);
    await dismiss(context("alice"), mbidFor("Yo La Tengo"));

    const exploration = await exploreAs("alice", "Seed B", AT_2);

    // Only Zola Jesus got a Reason from Seed B
    expect(exploration).toEqual({ seedName: "Seed B", added: 1 });
    expect(await names("alice")).toEqual(["Zola Jesus", "Xiu Xiu"]);
  });

  it("only dismisses for the Listener who dismissed", async () => {
    await exploreAs("alice", "Seed A");
    await exploreAs("bob", "Seed A");

    await dismiss(context("alice"), mbidFor("Xiu Xiu"));

    expect(await names("alice")).toEqual(["Yo La Tengo"]);
    expect(await names("bob")).toEqual(["Xiu Xiu", "Yo La Tengo"]);
  });

  it("can't find another Listener's Recommendation", async () => {
    await exploreAs("alice", "Seed A");
    await exploreAs("bob", "Seed C");

    await expect(
      dismiss(context("alice"), mbidFor("Wilco")),
    ).rejects.toMatchObject({ code: "recommendation_not_found" });
    expect(await names("bob")).toEqual(["Wilco"]);
  });
});

describe("Keep", () => {
  it("follows the Artist on Spotify and takes them out of the Inbox", async () => {
    await exploreAs("alice", "Seed A");
    const library = spotifyLibrary();

    const sending = await keep(context("alice"), mbidFor("Xiu Xiu"));

    expect(sending).toEqual({ sent: true });
    expect(library.requests).toEqual([
      { authorization: "Bearer stored-access", uris: artistUri("Xiu Xiu") },
    ]);
    expect(await names("alice")).toEqual(["Yo La Tengo"]);
    expect(await notSent("alice")).toEqual([]);
  });

  it("stays Kept but not sent when Spotify fails, until Retry sends it", async () => {
    await exploreAs("alice", "Seed A");
    const library = spotifyLibrary({
      fail: call => (call === 0 ? answer(503)() : undefined),
    });

    const sending = await keep(context("alice"), mbidFor("Xiu Xiu"));

    expect(sending).toEqual({ sent: false, error: "spotify_unavailable" });
    expect(await names("alice")).toEqual(["Yo La Tengo"]);
    expect(await notSent("alice")).toEqual(["Xiu Xiu"]);

    const retry = await retrySending(context("alice"), mbidFor("Xiu Xiu"));

    expect(retry).toEqual({ sent: true });
    expect(library.requests.map(r => r.uris)).toEqual([
      artistUri("Xiu Xiu"),
      artistUri("Xiu Xiu"),
    ]);
    expect(await notSent("alice")).toEqual([]);
  });

  it("stays not sent when Retry fails too", async () => {
    await exploreAs("alice", "Seed A");
    spotifyLibrary({ fail: answer(503) });
    await keep(context("alice"), mbidFor("Xiu Xiu"));

    const retry = await retrySending(context("alice"), mbidFor("Xiu Xiu"));

    expect(retry).toEqual({ sent: false, error: "spotify_unavailable" });
    expect(await notSent("alice")).toEqual(["Xiu Xiu"]);
  });

  it("stays not sent when Spotify answers something Loom didn't expect", async () => {
    await exploreAs("alice", "Seed A");
    spotifyLibrary({ fail: answer(400) });

    const sending = await keep(context("alice"), mbidFor("Xiu Xiu"));

    expect(sending).toEqual({ sent: false, error: null });
    expect(await names("alice")).toEqual(["Yo La Tengo"]);
    expect(await notSent("alice")).toEqual(["Xiu Xiu"]);
  });

  it("records a Not on Spotify Artist without calling Spotify", async () => {
    spotifyArtistSearch({ "Xiu Xiu": [] });
    await exploreAs("alice", "Seed A");
    const library = spotifyLibrary();

    const sending = await keep(context("alice"), mbidFor("Xiu Xiu"));

    expect(sending).toEqual({ sent: false, error: null });
    expect(library.requests).toEqual([]);
    expect(await names("alice")).toEqual(["Yo La Tengo"]);
    // Nothing to retry: Spotify has no such Artist
    expect(await notSent("alice")).toEqual([]);
  });

  it("sends to Spotify once when Kept twice", async () => {
    await exploreAs("alice", "Seed A");
    const library = spotifyLibrary();

    await keep(context("alice"), mbidFor("Xiu Xiu"));
    const again = await keep(context("alice"), mbidFor("Xiu Xiu"));

    expect(again).toEqual({ sent: true });
    expect(library.requests).toHaveLength(1);
  });

  it("sends to Spotify once when both Keeps of a double click arrive together", async () => {
    await exploreAs("alice", "Seed A");
    const library = spotifyLibrary();

    await Promise.all([
      keep(context("alice"), mbidFor("Xiu Xiu")),
      keep(context("alice"), mbidFor("Xiu Xiu")),
    ]);

    expect(library.requests).toHaveLength(1);
    expect(await names("alice")).toEqual(["Yo La Tengo"]);
  });

  it("leaves a Dismissed Artist Dismissed, without calling Spotify", async () => {
    await exploreAs("alice", "Seed A");
    const library = spotifyLibrary();
    await dismiss(context("alice"), mbidFor("Xiu Xiu"));

    await keep(context("alice"), mbidFor("Xiu Xiu"));
    await keep(context("alice"), mbidFor("Yo La Tengo"));

    expect(library.requests.map(r => r.uris)).toEqual([
      artistUri("Yo La Tengo"),
    ]);
    expect(await notSent("alice")).toEqual([]);
  });

  it("keeps a Kept Artist out when another Seed suggests them, without a new Reason", async () => {
    await exploreAs("alice", "Seed A", AT_1);
    spotifyLibrary();
    await keep(context("alice"), mbidFor("Yo La Tengo"));

    const exploration = await exploreAs("alice", "Seed B", AT_2);

    expect(exploration).toEqual({ seedName: "Seed B", added: 1 });
    expect(await names("alice")).toEqual(["Zola Jesus", "Xiu Xiu"]);
  });

  it("can't find another Listener's Recommendation, to Keep or to Retry", async () => {
    await exploreAs("bob", "Seed C");
    const library = spotifyLibrary({ fail: answer(503) });
    await keep(context("bob"), mbidFor("Wilco"));

    await expect(
      keep(context("alice"), mbidFor("Wilco")),
    ).rejects.toMatchObject({ code: "recommendation_not_found" });
    await expect(
      retrySending(context("alice"), mbidFor("Wilco")),
    ).rejects.toMatchObject({ code: "recommendation_not_found" });
    // Only bob's own Keep reached Spotify
    expect(library.requests).toHaveLength(1);
    expect(await notSent("bob")).toEqual(["Wilco"]);
  });
});

describe("Retry", () => {
  it("reports an Artist already sent as sent, without sending again", async () => {
    await exploreAs("alice", "Seed A");
    const library = spotifyLibrary();
    await keep(context("alice"), mbidFor("Xiu Xiu"));

    const retry = await retrySending(context("alice"), mbidFor("Xiu Xiu"));

    expect(retry).toEqual({ sent: true });
    expect(library.requests).toHaveLength(1);
  });

  it("leaves an Artist still in the Inbox there, without sending", async () => {
    await exploreAs("alice", "Seed A");
    const library = spotifyLibrary();

    const retry = await retrySending(context("alice"), mbidFor("Yo La Tengo"));

    expect(retry).toEqual({ sent: false, error: null });
    expect(library.requests).toEqual([]);
    expect(await names("alice")).toEqual(["Xiu Xiu", "Yo La Tengo"]);
    expect(await notSent("alice")).toEqual([]);
  });
});
