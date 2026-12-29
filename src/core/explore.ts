import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { chunks } from "@/db/chunks";
import { reasons, recommendations } from "@/db/schema";
import { similarArtists } from "@/listenbrainz/similar-artists";
import { findArtist, type Gate } from "@/musicbrainz/client";
import { findSpotifyArtist } from "@/spotify/artists";

// 5 values a row, to fit D1's 100 bound values per statement
const RECOMMENDATIONS_PER_INSERT = 16;

/** What an Exploration starts from: a name, plus a MusicBrainz ID when the Seed already has one */
export type ExplorationSeed = { name: string; mbid?: string };

export type Exploration = {
  // The Seed's MusicBrainz name, never Spotify's
  seedName: string;
  // Recommendations this Seed gave a new Reason
  added: number;
};

/** Asks ListenBrainz for artists similar to the Seed and adds them to the Listener's Inbox */
export async function explore(
  ctx: LoomContext,
  seed: ExplorationSeed,
  { musicBrainz }: { musicBrainz?: Gate } = {},
): Promise<Exploration> {
  // ListenBrainz takes MusicBrainz IDs, not names (ADR 0009)
  const identified = seed.mbid
    ? { mbid: seed.mbid, name: seed.name }
    : await findArtist(seed.name, { gate: musicBrainz });
  if (!identified) throw new LoomError("musicbrainz_no_match");

  const similar = await similarArtists(identified.mbid);
  if (similar.length === 0) return { seedName: identified.name, added: 0 };
  const mbids = similar.map(artist => artist.mbid);
  const theseRecommendations = and(
    eq(recommendations.listenerId, ctx.listenerId),
    inArray(recommendations.mbid, mbids),
  );

  // Artists already in the Inbox aren't searched again, to spare Spotify's shared quota
  const known = new Set(
    (
      await ctx.db
        .select({ mbid: recommendations.mbid })
        .from(recommendations)
        .where(theseRecommendations)
    ).map(row => row.mbid),
  );
  // Every Spotify search finishes before anything is stored, so a Spotify error adds nothing
  const fresh = [];
  for (const artist of similar) {
    if (known.has(artist.mbid)) continue;
    fresh.push({
      listenerId: ctx.listenerId,
      mbid: artist.mbid,
      name: artist.name,
      spotifyId: await findSpotifyArtist(ctx, artist.name),
    });
  }

  const recommendationInserts = chunks(fresh, RECOMMENDATIONS_PER_INSERT).map(
    chunk => ctx.db.insert(recommendations).values(chunk).onConflictDoNothing(),
  );
  const reasonInsert = ctx.db
    .insert(reasons)
    .select(
      ctx.db
        // Drizzle needs every column here, in order. A NULL id gets the next one
        .select({
          id: sql<number>`NULL`.as("id"),
          recommendationId: recommendations.id,
          source: sql<"listenbrainz">`'listenbrainz'`.as("source"),
          seedMbid: sql<string>`${identified.mbid}`.as("seed_mbid"),
          seedName: sql<string>`${identified.name}`.as("seed_name"),
          addedAt: sql<Date>`${ctx.now.getTime()}`.as("added_at"),
        })
        .from(recommendations)
        // A Kept or Dismissed Artist never comes back, so no Seed adds a Reason to them
        .where(
          and(
            theseRecommendations,
            notInArray(recommendations.triage, ["kept", "dismissed"]),
          ),
        ),
    )
    .onConflictDoNothing()
    .returning({ id: reasons.id });

  // One batch, so Recommendations are never stored without their Reasons
  const [first, ...rest] = [...recommendationInserts, reasonInsert];
  const results = await ctx.db.batch([first, ...rest]);
  const added = results.at(-1) as { id: number }[];
  return { seedName: identified.name, added: added.length };
}
