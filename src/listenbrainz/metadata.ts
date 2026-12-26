import { listenBrainzPaced, type Pacer } from "@/listenbrainz/client";

export type NamePair = { artistName: string; trackName: string };

export type RecordingMatch = { artistMbids: string[]; recordingMbid: string };

// ListenBrainz refuses the whole request above this
export const MAX_LOOKUPS_PER_REQUEST = 50;
// ListenBrainz refuses the whole request when artist and track names together are longer
export const MAX_LOOKUP_CHARACTERS = 250;
// More would make a URL longer than ListenBrainz's server takes
export const MAX_RECORDINGS_PER_REQUEST = 100;

// A no match carries only the echoed names and index
type LookupEntry = {
  index: number;
  artist_mbids?: string[];
  recording_mbid?: string;
};

type RecordingMetadata = Record<
  string,
  { release?: { release_group_mbid?: string } }
>;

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

/** Release-group MBIDs of the recordings' canonical releases, keyed by recording MBID */
export async function releaseGroups(
  recordingMbids: string[],
  pacer: Pacer,
  // false while the Listener waits on the page
  { retry = true }: { retry?: boolean } = {},
): Promise<Map<string, string>> {
  const groups = new Map<string, string>();
  for (
    let start = 0;
    start < recordingMbids.length;
    start += MAX_RECORDINGS_PER_REQUEST
  ) {
    const batch = recordingMbids.slice(
      start,
      start + MAX_RECORDINGS_PER_REQUEST,
    );
    // The lookup returns no release group. This endpoint needs no token
    const metadata = await listenBrainzPaced<RecordingMetadata>(
      pacer,
      "/1/metadata/recording/",
      null,
      { params: { recording_mbids: batch.join(","), inc: "release" }, retry },
    );
    for (const [recordingMbid, { release }] of Object.entries(metadata)) {
      if (release?.release_group_mbid) {
        groups.set(recordingMbid, release.release_group_mbid);
      }
    }
  }
  return groups;
}
