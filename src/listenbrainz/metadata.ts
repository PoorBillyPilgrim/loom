import { type } from "arktype";
import { type NamedArtist, splitCredit } from "@/listenbrainz/artist-names";
import { listenBrainzPaced, type Pacer } from "@/listenbrainz/client";

export type NamePair = { artistName: string; trackName: string };

export type RecordingMatch = { artistMbids: string[]; recordingMbid: string };

// ListenBrainz refuses the whole request above this
export const MAX_LOOKUPS_PER_REQUEST = 50;
// ListenBrainz refuses the whole request when artist and track names together are longer
export const MAX_LOOKUP_CHARACTERS = 250;
// ListenBrainz answers 502 to a URL much over 3.7 KB, e.g. 100 MBIDs with commas sent as %2C
export const MAX_RECORDINGS_PER_REQUEST = 50;

// A no match carries only the echoed names and index
type LookupEntry = {
  index: number;
  artist_mbids?: string[];
  recording_mbid?: string;
};

type RecordingMetadata = Record<
  string,
  { release?: { release_group_mbid?: string }; artist?: unknown }
>;

// Checked apart from the rest, so a changed answer costs only the names
const artistCredit = type({
  // The whole credit, e.g. "Queen & David Bowie"
  name: "string",
  artists: type({
    artist_mbid: "string",
    name: "string",
    join_phrase: "string",
  }).array(),
});

function creditedArtists(credit: typeof artistCredit.infer): NamedArtist[] {
  const names = splitCredit(
    credit.name,
    credit.artists.map(artist => ({
      name: artist.name,
      joinPhrase: artist.join_phrase,
    })),
  );
  return credit.artists.map((artist, i) => ({
    mbid: artist.artist_mbid,
    name: names[i],
  }));
}

export type RecordingDetails = {
  releaseGroupMbid: string | null;
  // Every credited Artist, in credit order
  artists: NamedArtist[];
};

/** One answer per pair, in the order given, or null for no match */
export async function lookUpRecordings(
  pairs: NamePair[],
  token: string,
  pacer: Pacer,
): Promise<(RecordingMatch | null)[]> {
  if (pairs.length === 0) return [];
  if (pairs.length > MAX_LOOKUPS_PER_REQUEST) {
    throw new Error(
      `ListenBrainz looks up at most ${MAX_LOOKUPS_PER_REQUEST} pairs at once`,
    );
  }

  // No release_name: ListenBrainz ignores the album for its own listens, and fails the batch on a null one
  const entries = await listenBrainzPaced<LookupEntry[]>(
    pacer,
    "/1/metadata/lookup/",
    token,
    {
      method: "POST",
      body: {
        recordings: pairs.map(pair => ({
          artist_name: pair.artistName,
          recording_name: pair.trackName,
        })),
      },
    },
  );

  const matches: (RecordingMatch | null)[] = pairs.map(() => null);
  for (const entry of entries) {
    if (entry.recording_mbid && entry.artist_mbids) {
      matches[entry.index] = {
        artistMbids: entry.artist_mbids,
        recordingMbid: entry.recording_mbid,
      };
    }
  }
  return matches;
}

/** Each recording's canonical release group and credited Artists, keyed by recording MBID. Recordings ListenBrainz doesn't know are left out */
export async function recordingDetails(
  recordingMbids: string[],
  pacer: Pacer,
  // false while the Listener waits on the page
  { retry = true }: { retry?: boolean } = {},
): Promise<Map<string, RecordingDetails>> {
  const details = new Map<string, RecordingDetails>();
  for (
    let start = 0;
    start < recordingMbids.length;
    start += MAX_RECORDINGS_PER_REQUEST
  ) {
    const batch = recordingMbids.slice(
      start,
      start + MAX_RECORDINGS_PER_REQUEST,
    );
    // The lookup returns no release group or Artist names. This endpoint needs no token
    const metadata = await listenBrainzPaced<RecordingMetadata>(
      pacer,
      "/1/metadata/recording/",
      null,
      {
        params: { recording_mbids: batch.join(","), inc: "artist release" },
        retry,
      },
    );
    for (const [recordingMbid, { release, artist }] of Object.entries(
      metadata,
    )) {
      const credit = artistCredit(artist);
      details.set(recordingMbid, {
        releaseGroupMbid: release?.release_group_mbid ?? null,
        artists: credit instanceof type.errors ? [] : creditedArtists(credit),
      });
    }
  }
  return details;
}
