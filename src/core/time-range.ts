import { type } from "arktype";

// Spotify's top-artist windows, e.g. "short_term" is about the last month
export const SpotifyTimeRange = type(
  "'short_term' | 'medium_term' | 'long_term'",
);
export type SpotifyTimeRange = typeof SpotifyTimeRange.infer;
