import { type } from "arktype";
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { SpotifyTimeRange } from "@/core/time-range";
import { getDb } from "@/db/client";
import { findSpotifyArtist } from "@/spotify/artists";
import searchResults from "../fixtures/spotify/search-artists.json";
import { insertListener } from "../helpers/auth";
import {
  insertSpotifyConnection,
  spotifyArtistSearch,
  spotifyIdFor,
} from "../helpers/spotify";
import { network } from "../network";

const NOW = new Date("2026-11-25T12:00:00Z");

const context = () => ({ db: getDb(env), env, listenerId: "alice", now: NOW });

describe("Spotify time range", () => {
  it.each(["short_term", "medium_term", "long_term"])(
    "accepts %s",
    timeRange => {
      expect(SpotifyTimeRange(timeRange)).toBe(timeRange);
    },
  );

  it.each(["forever", "SHORT_TERM", "", 30])("rejects %j", timeRange => {
    expect(SpotifyTimeRange(timeRange)).toBeInstanceOf(type.errors);
  });
});

describe("Finding an Artist on Spotify", () => {
  beforeEach(async () => {
    await insertListener("alice", NOW);
    await insertSpotifyConnection("alice", { accessToken: "alice-access" });
  });

  it("searches artists by name with the Listener's token", async () => {
    const log = spotifyArtistSearch();

    await findSpotifyArtist(context(), "Big Thief");

    expect(log.requests).toEqual([
      {
        authorization: "Bearer alice-access",
        params: { q: "Big Thief", type: "artist", limit: "10" },
      },
    ]);
  });

  it("is the one result with the same name, among others", async () => {
    // Recorded for "big thief": also "Big thief naruto", "Big Chief" and more
    network.use(
      http.get("https://api.spotify.com/v1/search", () =>
        HttpResponse.json(searchResults),
      ),
    );

    expect(await findSpotifyArtist(context(), "Big Thief")).toBe(
      "5QdyldG4Fl4TPiOIeMNpBZ",
    );
  });

  it.each([
    ["Sigur Ros", "Sigur Rós"],
    ["Florence and the Machine", "Florence + The Machine"],
    ["BIG THIEF", "Big Thief"],
  ])(
    "matches %j to Spotify's %j, ignoring accents, symbols and case",
    async (name, spotifyName) => {
      spotifyArtistSearch({ [name]: ["Someone Else", spotifyName] });

      expect(await findSpotifyArtist(context(), name)).toBe(
        spotifyIdFor(spotifyName, 1),
      );
    },
  );

  it("is Not on Spotify when nothing comes back", async () => {
    spotifyArtistSearch({ "Hudson Freeman": [] });

    expect(await findSpotifyArtist(context(), "Hudson Freeman")).toBeNull();
  });

  it("is Not on Spotify when no result has the same name", async () => {
    spotifyArtistSearch({ "Big Thief": ["Big Thief Tribute", "Big Chief"] });

    expect(await findSpotifyArtist(context(), "Big Thief")).toBeNull();
  });

  // Loom never guesses between artists who share a name
  it("is Not on Spotify when several results have the same name", async () => {
    spotifyArtistSearch({ Nirvana: ["Nirvana", "NIRVANA"] });

    expect(await findSpotifyArtist(context(), "Nirvana")).toBeNull();
  });
});
