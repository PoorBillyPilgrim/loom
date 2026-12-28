import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { LoomContext } from "@/core/context";
import { explore } from "@/core/explore";
import { inbox } from "@/core/inbox";
import { getDb } from "@/db/client";
import { recommendations } from "@/db/schema";
import { insertListener } from "../helpers/auth";
import {
  listenBrainzSimilarArtists,
  mbidFor,
  similarTo,
} from "../helpers/listenbrainz";
import {
  insertSpotifyConnection,
  spotifyArtistSearch,
} from "../helpers/spotify";

const AT_1 = new Date("2026-11-25T12:00:00Z");
const AT_2 = new Date("2026-11-25T13:00:00Z");
const AT_3 = new Date("2026-11-25T14:00:00Z");

const SEED_A = mbidFor("Seed A");
const SEED_B = mbidFor("Seed B");
const SEED_C = mbidFor("Seed C");
const SEED_D = mbidFor("Seed D");

function context(listenerId: string, now = AT_1): LoomContext {
  return { db: getDb(env), env, listenerId, now };
}

function exploreAs(listenerId: string, seedName: string, now: Date) {
  return explore(context(listenerId, now), {
    name: seedName,
    mbid: mbidFor(seedName),
  });
}

const names = async (listenerId: string) =>
  (await inbox(context(listenerId))).map(item => item.name);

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
    [SEED_D]: similarTo(SEED_D, "Vashti Bunyan"),
  });
  spotifyArtistSearch();
});

describe("The Inbox", () => {
  it("ranks Recommendations by Reason count, then newest Reason, then name", async () => {
    await exploreAs("alice", "Seed A", AT_1);
    await exploreAs("alice", "Seed B", AT_2);
    await exploreAs("alice", "Seed C", AT_3);
    await exploreAs("alice", "Seed D", AT_3);

    expect(await names("alice")).toEqual([
      // Two Reasons
      "Yo La Tengo",
      // One Reason each, newest first, then by name
      "Vashti Bunyan",
      "Wilco",
      "Zola Jesus",
      "Xiu Xiu",
    ]);
  });

  it("lists each Recommendation's Reasons newest first", async () => {
    await exploreAs("alice", "Seed A", AT_1);
    await exploreAs("alice", "Seed B", AT_2);

    const [yoLaTengo] = await inbox(context("alice"));
    expect(yoLaTengo).toEqual({
      mbid: mbidFor("Yo La Tengo"),
      name: "Yo La Tengo",
      spotifyId: expect.any(String) as unknown,
      reasons: [
        {
          source: "listenbrainz",
          seedMbid: SEED_B,
          seedName: "Seed B",
          addedAt: AT_2,
        },
        {
          source: "listenbrainz",
          seedMbid: SEED_A,
          seedName: "Seed A",
          addedAt: AT_1,
        },
      ],
    });
  });

  it("shows each Listener only their own Recommendations", async () => {
    await exploreAs("alice", "Seed A", AT_1);
    await exploreAs("bob", "Seed A", AT_1);
    await exploreAs("bob", "Seed C", AT_2);

    expect(await names("alice")).toEqual(["Xiu Xiu", "Yo La Tengo"]);
    expect(await names("bob")).toEqual(["Wilco", "Xiu Xiu", "Yo La Tengo"]);
    const [aliceXiuXiu] = await inbox(context("alice"));
    expect(aliceXiuXiu.reasons).toHaveLength(1);
  });

  it("leaves out Recommendations the Listener has triaged", async () => {
    await exploreAs("alice", "Seed A", AT_1);
    // Triage has no interface until #7
    await getDb(env)
      .update(recommendations)
      .set({ triage: "dismissed" })
      .where(eq(recommendations.mbid, mbidFor("Xiu Xiu")));

    expect(await names("alice")).toEqual(["Yo La Tengo"]);
  });
});
