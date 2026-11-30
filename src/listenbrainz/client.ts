import { LoomError } from "@/core/errors";
import { version } from "../../package.json";

export const LISTENBRAINZ_API_URL = "https://api.listenbrainz.org";
// ListenBrainz may block requests that don't say how to contact the app's maintainer
const USER_AGENT = `Loom/${version} ( https://github.com/PoorBillyPilgrim/loom )`;

export async function listenBrainzGet<T>(
  path: string,
  token: string,
  params: Record<string, string> = {},
): Promise<T> {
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
  if (!response.ok) {
    throw new Error(`ListenBrainz answered ${response.status} to GET ${path}`);
  }
  return response.json<T>();
}

type TokenValidation = { valid: boolean; user_name?: string };

// ListenBrainz answers an invalid token with a 200 and valid: false, not a 401
export async function validateToken(
  token: string,
): Promise<{ username: string } | null> {
  const { valid, user_name } = await listenBrainzGet<TokenValidation>(
    "/1/validate-token",
    token,
  );
  return valid && user_name ? { username: user_name } : null;
}
