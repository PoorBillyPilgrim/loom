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

export type AlbumRow = {
  name: string;
  artistName: string;
  mbid: string | null;
  listenCount: number;
};

export type TrackRow = AlbumRow;

type ArtistStats = {
  payload: {
    artists: {
      artist_name: string;
      artist_mbid?: string;
      listen_count: number;
    }[];
  };
};

type ReleaseGroupStats = {
  payload: {
    release_groups: {
      release_group_name: string;
      release_group_mbid?: string;
      artist_name: string;
      listen_count: number;
    }[];
  };
};

type RecordingStats = {
  payload: {
    recordings: {
      track_name: string;
      recording_mbid?: string;
      artist_name: string;
      listen_count: number;
    }[];
  };
};

/** null when ListenBrainz hasn't computed the Listener's stats yet */
async function userStats<T>(
  stat: "artists" | "release-groups" | "recordings",
  username: string,
  token: string,
  range: StatsRange,
) {
  return listenBrainzGet<T>(
    `/1/stats/user/${encodeURIComponent(username)}/${stat}`,
    token,
    { range, count: String(MAX_ROWS) },
  );
}

export async function topArtists(
  username: string,
  token: string,
  range: StatsRange,
): Promise<ArtistRow[] | null> {
  const stats = await userStats<ArtistStats>("artists", username, token, range);
  return (
    stats?.payload.artists.slice(0, MAX_ROWS).map(artist => ({
      name: artist.artist_name,
      mbid: artist.artist_mbid ?? null,
      listenCount: artist.listen_count,
    })) ?? null
  );
}

export async function topAlbums(
  username: string,
  token: string,
  range: StatsRange,
): Promise<AlbumRow[] | null> {
  const stats = await userStats<ReleaseGroupStats>(
    "release-groups",
    username,
    token,
    range,
  );
  return (
    stats?.payload.release_groups.slice(0, MAX_ROWS).map(album => ({
      name: album.release_group_name,
      artistName: album.artist_name,
      mbid: album.release_group_mbid ?? null,
      listenCount: album.listen_count,
    })) ?? null
  );
}

export async function topTracks(
  username: string,
  token: string,
  range: StatsRange,
): Promise<TrackRow[] | null> {
  const stats = await userStats<RecordingStats>(
    "recordings",
    username,
    token,
    range,
  );
  return (
    stats?.payload.recordings.slice(0, MAX_ROWS).map(track => ({
      name: track.track_name,
      artistName: track.artist_name,
      mbid: track.recording_mbid ?? null,
      listenCount: track.listen_count,
    })) ?? null
  );
}
