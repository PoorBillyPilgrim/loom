import type { LoomErrorCode } from "@/core/errors";

/** Plain messages for errors that reach the Listener as text, e.g. in a Chat */
export const MESSAGES = {
  listenbrainz_rate_limited: "ListenBrainz is busy. Try again in a minute.",
  listenbrainz_unavailable: "ListenBrainz isn't responding. Try again later.",
  listenbrainz_not_connected:
    "Link ListenBrainz on the Connections page so Loom can answer.",
  listenbrainz_account_not_found:
    "Loom can't find your ListenBrainz account. Link it again on the Connections page.",
  ollama_unavailable: "Loom can't reach Ollama. Check that it's running.",
  musicbrainz_unavailable: "MusicBrainz isn't responding. Try again later.",
} satisfies Partial<Record<LoomErrorCode, string>>;

export const COULDNT_ANSWER = "Loom couldn't answer that.";

/** The plain message for an error code, if the Listener should see one */
export function messageFor(code: LoomErrorCode): string | undefined {
  return (MESSAGES as Partial<Record<LoomErrorCode, string>>)[code];
}
