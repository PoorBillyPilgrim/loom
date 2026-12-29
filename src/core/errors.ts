export type LoomErrorCode =
  | "not_signed_in"
  | "not_owner"
  | "spotify_not_connected"
  | "spotify_needs_reconnect"
  | "spotify_quota_exceeded"
  | "spotify_rate_limited"
  | "spotify_unavailable"
  | "listenbrainz_token_invalid"
  | "listenbrainz_account_taken"
  | "listenbrainz_rate_limited"
  | "listenbrainz_unavailable"
  | "listenbrainz_not_connected"
  | "listenbrainz_account_not_found"
  | "ollama_unavailable"
  | "musicbrainz_unavailable"
  | "musicbrainz_no_match"
  | "recommendation_not_found";

/** An error the Listener should see a plain message for */
export class LoomError extends Error {
  readonly code: LoomErrorCode;

  constructor(code: LoomErrorCode) {
    super(code);
    this.name = "LoomError";
    this.code = code;
  }
}

export type Result<T> =
  { ok: true; value: T } | { ok: false; error: LoomErrorCode };

export async function toResult<T>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    if (error instanceof LoomError) return { ok: false, error: error.code };
    throw error;
  }
}

export type ListenBrainzErrorCode = Extract<
  LoomErrorCode,
  `listenbrainz_${string}`
>;

export function isListenBrainzError(
  code: LoomErrorCode,
): code is ListenBrainzErrorCode {
  return code.startsWith("listenbrainz_");
}

export type SpotifyErrorCode = Extract<LoomErrorCode, `spotify_${string}`>;

export function isSpotifyError(code: LoomErrorCode): code is SpotifyErrorCode {
  return code.startsWith("spotify_");
}
