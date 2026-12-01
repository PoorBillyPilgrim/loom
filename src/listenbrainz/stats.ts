import { listenBrainzGet } from "@/listenbrainz/client";

// ListenBrainz computes these ranges itself, e.g. this_month is the calendar month so far
export const STATS_RANGES = [
  "this_week",
  "this_month",
  "this_year",
  "week",
  "month",
  "quarter",
  "year",
  "half_yearly",
  "all_time",
] as const;

export type StatsRange = (typeof STATS_RANGES)[number];

const MAX_ROWS = 25;

export type ArtistRow = {
  name: string;
  mbid: string | null;
  listenCount: number;
};

type ArtistStats = {
  payload: {
    artists: {
      artist_name: string;
      artist_mbid?: string;
      listen_count: number;
    }[];
  };
};

export async function topArtists(
  username: string,
  token: string,
  range: StatsRange,
): Promise<ArtistRow[] | null> {
  const stats = await listenBrainzGet<ArtistStats>(
    `/1/stats/user/${encodeURIComponent(username)}/artists`,
    token,
    { range, count: String(MAX_ROWS) },
  );
  return stats.payload.artists.slice(0, MAX_ROWS).map(artist => ({
    name: artist.artist_name,
    mbid: artist.artist_mbid ?? null,
    listenCount: artist.listen_count,
  }));
}
