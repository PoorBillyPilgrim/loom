import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decryptToken } from "@/auth/crypto";
import {
  connectListenBrainz,
  listenBrainzConnection,
} from "@/core/connections";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { getDb } from "@/db/client";
import { connections } from "@/db/schema";
import { version } from "../../package.json";
import invalidToken from "../fixtures/listenbrainz/validate-token-invalid.json";
import browserCheck from "../fixtures/listenbrainz/browser-check.html?raw";
import validToken from "../fixtures/listenbrainz/validate-token-valid.json";
import { insertListener } from "../helpers/auth";
import { insertSpotifyConnection } from "../helpers/spotify";
import { network } from "../network";

const VALIDATE_URL = "https://api.listenbrainz.org/1/validate-token";
const USER_AGENT = `Loom/${version} ( https://github.com/PoorBillyPilgrim/loom )`;
const NOW = new Date("2026-11-29T12:00:00Z");
const LATER = new Date("2026-12-05T12:00:00Z");

// ListenBrainz user tokens are UUIDs
const TOKEN = "6f1d2c3b-0a9e-4b8d-9c7f-1e2d3c4b5a69";
const OTHER_TOKEN = "0b9a8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d";
const UNKNOWN_TOKEN = "00000000-0000-0000-0000-000000000000";

// The username in validate-token-valid.json
const USERNAME = "loom-listener";

let listenBrainzRequests: {
  authorization: string | null;
  userAgent: string | null;
}[];

function context(listenerId = "alice", now = NOW): LoomContext {
  return { db: getDb(env), env, listenerId, now };
}

/** validate-token answers valid for these tokens, and invalid for any other */
function listenBrainzAccepts(accounts: Record<string, object>) {
  network.use(
    http.get(VALIDATE_URL, ({ request }) => {
      const authorization = request.headers.get("Authorization");
      listenBrainzRequests.push({
        authorization,
        userAgent: request.headers.get("User-Agent"),
      });
      const token = authorization?.replace(/^Token /, "") ?? "";
      return HttpResponse.json(accounts[token] ?? invalidToken);
    }),
  );
}

function listenBrainzRespondsWith(response: () => Response) {
  network.use(
    http.get(VALIDATE_URL, ({ request }) => {
      listenBrainzRequests.push({
        authorization: request.headers.get("Authorization"),
        userAgent: request.headers.get("User-Agent"),
      });
      return response();
    }),
  );
}

function listenBrainzRows(listenerId = "alice") {
  return getDb(env)
    .select()
    .from(connections)
    .where(
      and(
        eq(connections.listenerId, listenerId),
        eq(connections.kind, "listenbrainz"),
      ),
    );
}

async function expectLoomError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

beforeEach(async () => {
  listenBrainzRequests = [];
  await insertListener("alice", NOW);
  await insertListener("bob", NOW);
});

describe("Connecting ListenBrainz", () => {
  beforeEach(() => {
    listenBrainzAccepts({
      [TOKEN]: validToken,
      [OTHER_TOKEN]: { ...validToken, user_name: "second-account" },
    });
  });

  it("stores a ListenBrainz Connection with the username from token validation", async () => {
    const connected = await connectListenBrainz(context(), TOKEN);

    expect(connected).toEqual({ username: USERNAME });
    const rows = await listenBrainzRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      listenerId: "alice",
      kind: "listenbrainz",
      externalAccountId: USERNAME,
      linkedAt: NOW,
      refreshTokenEnc: null,
      accessTokenExpiresAt: null,
      refreshTokenIssuedAt: null,
    });
  });

  it("checks the token with ListenBrainz, sending an identifiable User-Agent", async () => {
    await connectListenBrainz(context(), TOKEN);

    expect(listenBrainzRequests).toEqual([
      { authorization: `Token ${TOKEN}`, userAgent: USER_AGENT },
    ]);
  });

  it("stores the token encrypted, never in plain text", async () => {
    await connectListenBrainz(context(), TOKEN);

    const rows = await listenBrainzRows();
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.accessTokenEnc).not.toBeNull();
    expect(
      await decryptToken(row.accessTokenEnc!, env.TOKEN_ENCRYPTION_KEY),
    ).toBe(TOKEN);
    expect(JSON.stringify(row)).not.toContain(TOKEN);
  });

  it("trims a pasted token before checking and storing it", async () => {
    await connectListenBrainz(context(), `  ${TOKEN}\n`);

    expect(listenBrainzRequests.map(r => r.authorization)).toEqual([
      `Token ${TOKEN}`,
    ]);
    const rows = await listenBrainzRows();
    expect(rows).toHaveLength(1);
    expect(
      await decryptToken(rows[0].accessTokenEnc!, env.TOKEN_ENCRYPTION_KEY),
    ).toBe(TOKEN);
  });

  it("refuses a token ListenBrainz says is invalid, and stores nothing", async () => {
    await expectLoomError(
      connectListenBrainz(context(), UNKNOWN_TOKEN),
      "listenbrainz_token_invalid",
    );

    expect(listenBrainzRequests).toHaveLength(1);
    expect(await listenBrainzRows()).toEqual([]);
  });

  it.each(["", "   "])(
    "refuses a blank token (%j) without asking ListenBrainz",
    async blank => {
      await expectLoomError(
        connectListenBrainz(context(), blank),
        "listenbrainz_token_invalid",
      );

      expect(listenBrainzRequests).toHaveLength(0);
      expect(await listenBrainzRows()).toEqual([]);
    },
  );

  it("updates the same Connection when a new token is pasted", async () => {
    await connectListenBrainz(context(), TOKEN);
    const [first] = await listenBrainzRows();

    const connected = await connectListenBrainz(
      context("alice", LATER),
      OTHER_TOKEN,
    );

    expect(connected).toEqual({ username: "second-account" });
    const rows = await listenBrainzRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(first.id);
    expect(rows[0].linkedAt).toEqual(NOW);
    expect(rows[0].externalAccountId).toBe("second-account");
    expect(
      await decryptToken(rows[0].accessTokenEnc!, env.TOKEN_ENCRYPTION_KEY),
    ).toBe(OTHER_TOKEN);
  });

  it("keeps the existing Connection when a new token is invalid", async () => {
    await connectListenBrainz(context(), TOKEN);
    const before = await listenBrainzRows();

    await expectLoomError(
      connectListenBrainz(context("alice", LATER), UNKNOWN_TOKEN),
      "listenbrainz_token_invalid",
    );

    expect(await listenBrainzRows()).toEqual(before);
  });

  it("refuses a ListenBrainz account another Listener already connected", async () => {
    listenBrainzAccepts({
      [TOKEN]: validToken,
      [OTHER_TOKEN]: validToken,
    });
    await connectListenBrainz(context("bob"), OTHER_TOKEN);
    const bobBefore = await listenBrainzRows("bob");

    await expectLoomError(
      connectListenBrainz(context("alice"), TOKEN),
      "listenbrainz_account_taken",
    );

    expect(await listenBrainzRows("alice")).toEqual([]);
    expect(await listenBrainzRows("bob")).toEqual(bobBefore);
  });

  it("leaves the Listener's Spotify Connection alone", async () => {
    await insertSpotifyConnection("alice");
    const spotify = () =>
      getDb(env)
        .select()
        .from(connections)
        .where(
          and(
            eq(connections.listenerId, "alice"),
            eq(connections.kind, "spotify"),
          ),
        );
    const before = await spotify();

    await connectListenBrainz(context(), TOKEN);

    expect(await spotify()).toEqual(before);
  });
});

describe("Connecting ListenBrainz while ListenBrainz is struggling", () => {
  it.each([
    [
      "a rate limit (429)",
      () =>
        HttpResponse.json(
          { code: 429, error: "Too many requests." },
          { status: 429, headers: { "X-RateLimit-Reset-In": "8" } },
        ),
      "listenbrainz_rate_limited",
    ],
    [
      "an outage (503)",
      () => new HttpResponse("Service Unavailable", { status: 503 }),
      "listenbrainz_unavailable",
    ],
    [
      "a network failure",
      () => HttpResponse.error(),
      "listenbrainz_unavailable",
    ],
    [
      "a browser check (200 with HTML)",
      () => HttpResponse.html(browserCheck),
      "listenbrainz_unavailable",
    ],
  ])("shows %s plainly and stores nothing", async (_, response, code) => {
    listenBrainzRespondsWith(response);

    await expectLoomError(connectListenBrainz(context(), TOKEN), code);

    expect(listenBrainzRequests).toHaveLength(1);
    expect(await listenBrainzRows()).toEqual([]);
  });

  it("logs what came back when ListenBrainz isn't responding", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    listenBrainzRespondsWith(() => HttpResponse.html(browserCheck));

    await expectLoomError(
      connectListenBrainz(context(), TOKEN),
      "listenbrainz_unavailable",
    );

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("GET /1/validate-token"),
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("text/html"));
    warn.mockRestore();
  });

  it("treats any other error response as a Loom bug, not a Listener message", async () => {
    // Recorded: what ListenBrainz sends when the Authorization header is missing
    listenBrainzRespondsWith(() =>
      HttpResponse.json(
        { code: 400, error: "You need to provide an Authorization token." },
        { status: 400 },
      ),
    );

    const error = await connectListenBrainz(context(), TOKEN).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(LoomError);
    expect(await listenBrainzRows()).toEqual([]);
  });

  it("refuses a token when ListenBrainz answers with no content", async () => {
    listenBrainzRespondsWith(() => new HttpResponse(null, { status: 204 }));

    await expectLoomError(
      connectListenBrainz(context(), TOKEN),
      "listenbrainz_token_invalid",
    );

    expect(await listenBrainzRows()).toEqual([]);
  });

  it("refuses a valid token that comes back without a username, since later fetches need one", async () => {
    listenBrainzAccepts({
      [TOKEN]: { code: 200, message: "Token valid.", valid: true },
    });

    await expectLoomError(
      connectListenBrainz(context(), TOKEN),
      "listenbrainz_token_invalid",
    );

    expect(await listenBrainzRows()).toEqual([]);
  });
});

describe("The Listener's ListenBrainz Connection", () => {
  beforeEach(() => {
    listenBrainzAccepts({
      [TOKEN]: validToken,
      [OTHER_TOKEN]: { ...validToken, user_name: "bobs-account" },
    });
  });

  it("is null before they connect ListenBrainz", async () => {
    expect(await listenBrainzConnection(context())).toBeNull();
  });

  it("shows the connected username", async () => {
    await connectListenBrainz(context(), TOKEN);

    expect(await listenBrainzConnection(context())).toEqual({
      username: USERNAME,
    });
  });

  it("is only ever the Listener's own", async () => {
    await connectListenBrainz(context("bob"), OTHER_TOKEN);

    expect(await listenBrainzConnection(context("alice"))).toBeNull();
    expect(await listenBrainzConnection(context("bob"))).toEqual({
      username: "bobs-account",
    });
  });
});
