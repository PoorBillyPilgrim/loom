import type { LoomErrorCode } from "@/core/errors";

/** Plain messages for errors that reach the Listener as text, e.g. in a Conversation */
export const MESSAGES = {
  listenbrainz_rate_limited: "ListenBrainz is busy. Try again in a minute.",
  listenbrainz_unavailable: "ListenBrainz isn't responding. Try again later.",
  listenbrainz_not_connected:
    "Link ListenBrainz on the Connections page so Loom can answer.",
  ollama_unavailable: "Loom can't reach Ollama. Check that it's running.",
} satisfies Partial<Record<LoomErrorCode, string>>;

export const COULDNT_ANSWER = "Loom couldn't answer that.";
