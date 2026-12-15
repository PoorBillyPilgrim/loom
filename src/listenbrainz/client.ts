import { LoomError } from "@/core/errors";
import { version } from "../../package.json";

export const LISTENBRAINZ_API_URL = "https://api.listenbrainz.org";
// ListenBrainz may block requests that don't say how to contact the app's maintainer
const USER_AGENT = `Loom/${version} ( https://github.com/PoorBillyPilgrim/loom )`;

/** The JSON body, or null for 204 No Content, e.g. stats ListenBrainz hasn't computed yet */
export async function listenBrainzGet<T>(
  path: string,
  token: string,
  params: Record<string, string> = {},
): Promise<T | null> {
  const url = new URL(`${LISTENBRAINZ_API_URL}${path}`);
  url.search = new URLSearchParams(params).toString();

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Token ${token}`, "User-Agent": USER_AGENT },
    });
  } catch {
    throw new LoomError("listenbrainz_unavailable");
  }

  if (response.status === 429) throw new LoomError("listenbrainz_rate_limited");
  if (response.status >= 500) throw new LoomError("listenbrainz_unavailable");
  // e.g. the linked account was deleted or renamed
  if (response.status === 404) {
    throw new LoomError("listenbrainz_account_not_found");
  }
  if (!response.ok) {
    throw new Error(`ListenBrainz answered ${response.status} to GET ${path}`);
  }
  if (response.status === 204) return null;
  // ListenBrainz's browser check answers 200 with an HTML page that API clients can't pass
  if (!response.headers.get("Content-Type")?.includes("json")) {
    throw new LoomError("listenbrainz_unavailable");
  }
  return response.json<T>();
}

type TokenValidation = { valid: boolean; user_name?: string };

// ListenBrainz answers an invalid token with a 200 and valid: false, not a 401
export async function validateToken(
  token: string,
): Promise<{ username: string } | null> {
  const validation = await listenBrainzGet<TokenValidation>(
    "/1/validate-token",
    token,
  );
  return validation?.valid && validation.user_name
    ? { username: validation.user_name }
    : null;
}
