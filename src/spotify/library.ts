import { spotifyPut, type SpotifyContext } from "@/spotify/client";

/** Follows an Artist on Spotify. Since February 2026 that goes through the library endpoint, not /me/following */
export async function followArtist(
  ctx: SpotifyContext,
  spotifyId: string,
): Promise<void> {
  await spotifyPut(ctx, "/me/library", { uris: `spotify:artist:${spotifyId}` });
}
