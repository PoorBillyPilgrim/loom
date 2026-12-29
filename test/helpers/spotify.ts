import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { encryptToken } from "@/auth/crypto";
import { getDb } from "@/db/client";
import { connections } from "@/db/schema";
import { network } from "../network";

const SEARCH_URL = "https://api.spotify.com/v1/search";
const LIBRARY_URL = "https://api.spotify.com/v1/me/library";

/** A made-up Spotify ID, readable in test output, e.g. "Sigur Rós" -> "spotify:sigur-rós" */
export function spotifyIdFor(name: string, nth = 0) {
  const id = `spotify:${name.toLowerCase().replace(/\s+/g, "-")}`;
  return nth === 0 ? id : `${id}:${nth}`;
}

export type SpotifySearchLog = {
  requests: { authorization: string | null; params: Record<string, string> }[];
};

/**
 * Spotify's artist search, answering in the shape of search-artists.json.
 * Each query finds one artist named as the query, unless `results` lists the names Spotify finds for it.
 * `fail` picks searches (0-based) to answer with its response instead.
 */
export function spotifyArtistSearch(
  results: Record<string, string[]> = {},
  {
    fail = () => undefined,
  }: { fail?: (call: number) => Response | undefined } = {},
): SpotifySearchLog {
  const log: SpotifySearchLog = { requests: [] };
  network.use(
    http.get(SEARCH_URL, ({ request }) => {
      const params = Object.fromEntries(new URL(request.url).searchParams);
      const call = log.requests.length;
      log.requests.push({
        authorization: request.headers.get("Authorization"),
        params,
      });
      const failure = fail(call);
      if (failure) return failure;
      const names = results[params.q] ?? [params.q];
      const items = names.map((name, nth) => {
        const id = spotifyIdFor(name, nth);
        return {
          external_urls: { spotify: `https://open.spotify.com/artist/${id}` },
          href: `https://api.spotify.com/v1/artists/${id}`,
          id,
          images: [],
          name,
          type: "artist",
          uri: `spotify:artist:${id}`,
        };
      });
      return HttpResponse.json({
        artists: {
          href: request.url,
          limit: 10,
          next: null,
          offset: 0,
          previous: null,
          total: items.length,
          items,
        },
      });
    }),
  );
  return log;
}

export type SpotifyLibraryLog = {
  requests: { authorization: string | null; uris: string | null }[];
};

/**
 * Spotify's save-or-follow endpoint, answering an empty 200 as Spotify does.
 * `fail` picks requests (0-based) to answer with its response instead.
 */
export function spotifyLibrary({
  fail = () => undefined,
}: { fail?: (call: number) => Response | undefined } = {}): SpotifyLibraryLog {
  const log: SpotifyLibraryLog = { requests: [] };
  network.use(
    http.put(LIBRARY_URL, ({ request }) => {
      const call = log.requests.length;
      log.requests.push({
        authorization: request.headers.get("Authorization"),
        uris: new URL(request.url).searchParams.get("uris"),
      });
      return fail(call) ?? new HttpResponse(null, { status: 200 });
    }),
  );
  return log;
}

type ConnectionOptions = {
  accessToken?: string | null;
  refreshToken?: string | null;
  accessTokenExpiresAt?: Date | null;
  refreshTokenIssuedAt?: Date;
  linkedAt?: Date;
};

const encrypt = (token: string | null) =>
  token === null ? null : encryptToken(token, env.TOKEN_ENCRYPTION_KEY);

/** A Spotify Connection as the Connect Spotify callback stores it */
export async function insertSpotifyConnection(
  listenerId: string,
  {
    accessToken = "stored-access",
    refreshToken = "stored-refresh",
    accessTokenExpiresAt = new Date("2026-11-25T13:00:00Z"),
    refreshTokenIssuedAt = new Date("2026-11-01T12:00:00Z"),
    linkedAt = new Date("2026-11-01T12:00:00Z"),
  }: ConnectionOptions = {},
) {
  await getDb(env)
    .insert(connections)
    .values({
      id: `connection-${listenerId}`,
      listenerId,
      kind: "spotify",
      externalAccountId: `spotify-${listenerId}`,
      accessTokenEnc: await encrypt(accessToken),
      refreshTokenEnc: await encrypt(refreshToken),
      accessTokenExpiresAt,
      refreshTokenIssuedAt,
      linkedAt,
    });
}
