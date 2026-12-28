import { LoomError } from "@/core/errors";
import { USER_AGENT } from "@/user-agent";

export const LISTENBRAINZ_API_URL = "https://api.listenbrainz.org";

// ListenBrainz asks clients for no more than 1 request per second
const MIN_GAP_MS = 1000;
// For a 429 or an empty window without X-RateLimit-Reset-In
const DEFAULT_RESET_IN_SECONDS = 10;
const MAX_RATE_LIMIT_RETRIES = 3;
// ListenBrainz's outages and browser check come and go, so a long run waits and tries again
const RETRY_WAITS_MS = [5_000, 15_000, 45_000];

type Method = "GET" | "POST";

// Labs endpoints are undocumented and experimental, so they stay inside this client (ADR 0009)
const LISTENBRAINZ_LABS_URL = "https://labs.api.listenbrainz.org";

function listenBrainzUrl(
  path: string,
  params: Record<string, string>,
  base = LISTENBRAINZ_API_URL,
) {
  const url = new URL(`${base}${path}`);
  url.search = new URLSearchParams(params).toString();
  return url;
}

type Sent = { response: Response } | { noResponse: string };

async function send(
  url: URL,
  method: Method,
  token: string | null,
  body: unknown,
): Promise<Sent> {
  const headers: Record<string, string> = { "User-Agent": USER_AGENT };
  if (token) headers.Authorization = `Token ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    const response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { response };
  } catch (error) {
    return {
      noResponse: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Why ListenBrainz isn't responding usefully, e.g. "503", or null when it is */
function notRespondingCause(sent: Sent): string | null {
  if ("noResponse" in sent) return `no response (${sent.noResponse})`;
  const { response } = sent;
  if (response.status >= 500) return String(response.status);
  // ListenBrainz's browser check answers 200 with an HTML page that API clients can't pass
  const contentType = response.headers.get("Content-Type") ?? "no content type";
  if (response.ok && response.status !== 204 && !contentType.includes("json")) {
    return `${response.status} with ${contentType}, not JSON`;
  }
  return null;
}

// The Listener only sees "ListenBrainz isn't responding", so the dev server log says why
function warnNotResponding(method: Method, path: string, cause: string) {
  console.warn(`ListenBrainz isn't responding to ${method} ${path}: ${cause}`);
}

/** The JSON body, or null for 204 No Content */
async function readJson<T>(
  response: Response,
  method: Method,
  path: string,
): Promise<T | null> {
  if (response.status === 429) throw new LoomError("listenbrainz_rate_limited");
  // e.g. the linked account was deleted or renamed
  if (response.status === 404) {
    throw new LoomError("listenbrainz_account_not_found");
  }
  if (!response.ok) {
    throw new Error(
      `ListenBrainz answered ${response.status} to ${method} ${path}`,
    );
  }
  if (response.status === 204) return null;
  return response.json<T>();
}

/** The JSON body, or null for 204 No Content */
export async function listenBrainzGet<T>(
  path: string,
  token: string,
  params: Record<string, string> = {},
): Promise<T | null> {
  const sent = await send(
    listenBrainzUrl(path, params),
    "GET",
    token,
    undefined,
  );
  const cause = notRespondingCause(sent);
  if (cause !== null || !("response" in sent)) {
    warnNotResponding("GET", path, cause ?? "no response");
    throw new LoomError("listenbrainz_unavailable");
  }
  return readJson<T>(sent.response, "GET", path);
}

/** A labs endpoint's JSON, for the caller to check. Labs take no token, and a 404 isn't about the Listener's account */
export async function listenBrainzLabsGet(
  path: string,
  params: Record<string, string>,
): Promise<unknown> {
  const url = listenBrainzUrl(path, params, LISTENBRAINZ_LABS_URL);
  const sent = await send(url, "GET", null, undefined);
  const cause = notRespondingCause(sent);
  if (cause !== null || !("response" in sent)) {
    warnNotResponding("GET", path, cause ?? "no response");
    throw new LoomError("listenbrainz_unavailable");
  }
  const { response } = sent;
  if (response.status === 429) throw new LoomError("listenbrainz_rate_limited");
  if (!response.ok) {
    warnNotResponding("GET", path, String(response.status));
    throw new LoomError("listenbrainz_unavailable");
  }
  try {
    return await response.json();
  } catch {
    warnNotResponding("GET", path, "JSON that won't parse");
    throw new LoomError("listenbrainz_unavailable");
  }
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

/** What Loom fetches a Listener's ListenBrainz data with */
export type ListenBrainzCredentials = { username: string; token: string };

export type Clock = {
  sleep: (ms: number) => Promise<void>;
  now: () => number;
};

/** Spaces out requests within one matching run */
export type Pacer = {
  wait: () => Promise<void>;
  record: (response: Response) => void;
  pause: (ms: number) => Promise<void>;
};

const realClock: Clock = {
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  now: () => Date.now(),
};

function resetInSeconds(response: Response): number {
  const value = response.headers.get("X-RateLimit-Reset-In")?.trim() ?? "";
  return /^\d+$/.test(value) ? Number(value) : DEFAULT_RESET_IN_SECONDS;
}

// The first request waits too, since the last run's final request may have just gone out
export function createPacer(clock: Clock = realClock): Pacer {
  let nextAt = clock.now() + MIN_GAP_MS;
  return {
    wait: async () => {
      const ms = nextAt - clock.now();
      if (ms > 0) await clock.sleep(ms);
    },
    record: response => {
      const now = clock.now();
      nextAt = now + MIN_GAP_MS;
      const windowEmpty =
        response.status === 429 ||
        response.headers.get("X-RateLimit-Remaining") === "0";
      if (windowEmpty) {
        nextAt = Math.max(nextAt, now + resetInSeconds(response) * 1000);
      }
    },
    pause: ms => clock.sleep(ms),
  };
}

/** A request that waits its turn. For long runs such as matching, it also waits out 429s and outages */
export async function listenBrainzPaced<T>(
  pacer: Pacer,
  path: string,
  token: string | null,
  {
    method = "GET",
    params = {},
    body,
    retry = true,
  }: {
    method?: Method;
    params?: Record<string, string>;
    body?: unknown;
    // false while the Listener waits on the page: the first 429 or outage ends the call
    retry?: boolean;
  } = {},
): Promise<T> {
  const url = listenBrainzUrl(path, params);
  let rateLimits = 0;
  let failures = 0;
  for (;;) {
    await pacer.wait();
    const sent = await send(url, method, token, body);
    if ("response" in sent) {
      const { response } = sent;
      pacer.record(response);
      const retryRateLimit = retry && rateLimits < MAX_RATE_LIMIT_RETRIES;
      if (response.status === 429 && retryRateLimit) {
        rateLimits += 1;
        continue;
      }
      // e.g. the Listener reset their token on ListenBrainz
      if (response.status === 401) {
        throw new LoomError("listenbrainz_token_invalid");
      }
    }

    const cause = notRespondingCause(sent);
    if (cause === null && "response" in sent) {
      const json = await readJson<T>(sent.response, method, path);
      if (json === null) {
        throw new Error(`ListenBrainz answered 204 to ${method} ${path}`);
      }
      return json;
    }

    warnNotResponding(method, path, cause ?? "no response");
    if (!retry || failures === RETRY_WAITS_MS.length) {
      throw new LoomError("listenbrainz_unavailable");
    }
    await pacer.pause(RETRY_WAITS_MS[failures]);
    failures += 1;
  }
}
