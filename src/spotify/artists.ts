import { artistNameKey } from "@/core/artist-name";
import type { Seed } from "@/core/seeds";
import { spotifyGet, type SpotifyContext } from "@/spotify/client";
import type { SpotifyTimeRange } from "@/core/time-range";

type SpotifyArtist = {
  id: string;
  name: string;
  images: { url: string }[];
};

type Paging<T> = { items: T[] };

export async function topArtists(
  ctx: SpotifyContext,
  timeRange: SpotifyTimeRange = "short_term",
): Promise<Seed[]> {
  const { items } = await spotifyGet<Paging<SpotifyArtist>>(
    ctx,
    "/me/top/artists",
    { time_range: timeRange },
  );
  return items.map(toSeed);
}

export async function searchArtists(
  ctx: SpotifyContext,
  query: string,
): Promise<Seed[]> {
  // Development Mode caps search results at 10
  const { artists } = await spotifyGet<{ artists: Paging<SpotifyArtist> }>(
    ctx,
    "/search",
    { q: query, type: "artist", limit: "10" },
  );
  return artists.items.map(toSeed);
}

/** The Spotify ID of the one artist with this name, or null when Spotify has none or several (Not on Spotify) */
export async function findSpotifyArtist(
  ctx: SpotifyContext,
  name: string,
): Promise<string | null> {
  const { artists } = await spotifyGet<{ artists: Paging<SpotifyArtist> }>(
    ctx,
    "/search",
    { q: name, type: "artist", limit: "10" },
  );
  const key = artistNameKey(name);
  const sameName = artists.items.filter(
    artist => artistNameKey(artist.name) === key,
  );
  return sameName.length === 1 ? sameName[0].id : null;
}

// Spotify lists images widest first, and Seed cards only need a small one
function toSeed({ id, name, images }: SpotifyArtist): Seed {
  return { spotifyId: id, name, imageUrl: images.at(-1)?.url ?? null };
}
