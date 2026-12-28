import type { Exploration } from "@/core/explore";
import { isSpotifyError, type LoomErrorCode, type Result } from "@/core/errors";
import { MESSAGES } from "@/core/messages";

export type ExplorationMessage = {
  color: "green" | "gray" | "yellow" | "red";
  text: string;
  // Added something worth opening the Inbox for
  toInbox: boolean;
};

// Errors an Exploration can end in. Others mean a Loom bug
const EXPLORE_ERRORS: Partial<Record<LoomErrorCode, string>> = {
  musicbrainz_unavailable: MESSAGES.musicbrainz_unavailable,
  listenbrainz_rate_limited: MESSAGES.listenbrainz_rate_limited,
  listenbrainz_unavailable: MESSAGES.listenbrainz_unavailable,
};

/** What the Listener sees after exploring from the Seed they clicked, or null when the page shows something else: sign-in, or Spotify's own alert */
export function explorationMessage(
  clickedName: string,
  result: Result<Exploration>,
): ExplorationMessage | null {
  if (result.ok) {
    // The MusicBrainz name, since Chat will report these too and its model never sees Spotify data (ADR 0011)
    const { seedName, added } = result.value;
    return added > 0
      ? {
          color: "green",
          text: `Added ${added} from ${seedName}`,
          toInbox: true,
        }
      : { color: "gray", text: `Nothing new from ${seedName}`, toInbox: false };
  }
  const { error } = result;
  if (error === "not_signed_in" || isSpotifyError(error)) return null;
  if (error === "musicbrainz_no_match") {
    return {
      color: "yellow",
      text: `Couldn't find ${clickedName} in MusicBrainz`,
      toInbox: false,
    };
  }
  const text = EXPLORE_ERRORS[error];
  return text
    ? { color: "red", text, toInbox: false }
    : explorationFailed(clickedName);
}

/** When the request itself failed, e.g. the dev server stopped */
export function explorationFailed(clickedName: string): ExplorationMessage {
  return {
    color: "red",
    text: `Exploring ${clickedName} failed. Try again.`,
    toInbox: false,
  };
}
