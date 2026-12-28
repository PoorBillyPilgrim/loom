import { type } from "arktype";
import { LoomError } from "@/core/errors";
import { listenBrainzLabsGet } from "@/listenbrainz/client";

// ListenBrainz's own pick for its similar-artists pages. It answers with the top 100
const ALGORITHM =
  "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30";
const MAX_SIMILAR = 20;

const SimilarAnswer = type({
  artist_mbid: "string",
  name: "string",
  score: "number",
}).array();

export type SimilarArtist = { mbid: string; name: string };

/** About 20 Artists ListenBrainz finds similar to the Seed, most similar first */
export async function similarArtists(
  seedMbid: string,
): Promise<SimilarArtist[]> {
  const answer = SimilarAnswer(
    await listenBrainzLabsGet("/similar-artists/json", {
      artist_mbids: seedMbid,
      algorithm: ALGORITHM,
    }),
  );
  // The endpoint is experimental, so a new shape reads as ListenBrainz not responding
  if (answer instanceof type.errors) {
    console.warn(`ListenBrainz's similar artists changed: ${answer.summary}`);
    throw new LoomError("listenbrainz_unavailable");
  }
  return answer
    .filter(artist => artist.artist_mbid !== seedMbid)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SIMILAR)
    .map(artist => ({ mbid: artist.artist_mbid, name: artist.name }));
}
