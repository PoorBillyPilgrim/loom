import { type } from "arktype";
import { LoomError } from "@/core/errors";
import {
  type ListenBrainzCredentials,
  listenBrainzPaced,
  type Pacer,
} from "@/listenbrainz/client";

// ListenBrainz quietly cuts a larger count to this
export const LISTENS_PER_PAGE = 1000;

export type FetchedListen = {
  // Whole seconds, as ListenBrainz stores them
  listenedAt: Date;
  artistName: string;
  trackName: string;
  albumName: string | null;
  // e.g. "spotify.com" when ListenBrainz got it from Spotify
  musicService: string | null;
  artistMbids: string[] | null;
  // Same order as artistMbids, or null when ListenBrainz doesn't name every one
  artistNames: string[] | null;
  recordingMbid: string | null;
  releaseGroupMbid: string | null;
};

/** ListenBrainz got the listen from Spotify */
export function fromSpotify(listen: FetchedListen) {
  return listen.musicService === "spotify.com";
}

// mbid_mapping is missing until ListenBrainz matches the listen, and its other fields only appear when known
// Optional fields can also be null
const listensAnswer = type({
  payload: {
    listens: type({
      listened_at: "number.integer",
      track_metadata: {
        artist_name: "string",
        track_name: "string",
        "release_name?": "string | null",
        "additional_info?": type({ "music_service?": "string | null" }).or(
          "null",
        ),
        "mbid_mapping?": type({
          recording_mbid: "string",
          "artist_mbids?": "string[] | null",
          // Checked by artistNames, so a bad entry costs only the names
          "artists?": "unknown",
          "release_group_mbid?": "string | null",
        }).or("null"),
      },
    }).array(),
  },
});

const creditedArtists = type({
  artist_mbid: "string",
  artist_credit_name: "string",
}).array();

/** Each credited Artist's name, found by MBID, or null unless every one is named */
function artistNames(
  artistMbids: string[] | null | undefined,
  artists: unknown,
): string[] | null {
  const credited = creditedArtists(artists);
  if (!artistMbids || credited instanceof type.errors) return null;
  const names = artistMbids.map(
    mbid =>
      credited.find(artist => artist.artist_mbid === mbid)?.artist_credit_name,
  );
  return names.every(name => name !== undefined) ? names : null;
}

/** The Listener's first 1,000 listens after minTs (seconds), newest first */
export async function listensPage(
  { username, token }: ListenBrainzCredentials,
  minTs: number,
  pacer: Pacer,
): Promise<FetchedListen[]> {
  const path = `/1/user/${encodeURIComponent(username)}/listens`;
  // The Listener is waiting on the page, so nothing is retried
  const answer = await listenBrainzPaced<unknown>(pacer, path, token, {
    params: { min_ts: String(minTs), count: String(LISTENS_PER_PAGE) },
    retry: false,
  });

  // Reading a changed answer as no listens would end the fetch as if Loom were up to date
  const read = listensAnswer(answer);
  if (read instanceof type.errors) {
    console.warn(
      `ListenBrainz's listens answer changed shape: ${read.summary}`,
    );
    throw new LoomError("listenbrainz_unavailable");
  }

  return read.payload.listens.map(({ listened_at, track_metadata: track }) => ({
    listenedAt: new Date(listened_at * 1000),
    artistName: track.artist_name,
    trackName: track.track_name,
    albumName: track.release_name ?? null,
    musicService: track.additional_info?.music_service ?? null,
    artistMbids: track.mbid_mapping?.artist_mbids ?? null,
    artistNames: artistNames(
      track.mbid_mapping?.artist_mbids,
      track.mbid_mapping?.artists,
    ),
    recordingMbid: track.mbid_mapping?.recording_mbid ?? null,
    releaseGroupMbid: track.mbid_mapping?.release_group_mbid ?? null,
  }));
}
