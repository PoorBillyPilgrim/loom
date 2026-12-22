import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { plays } from "@/db/schema";
import {
  matchProgressAsListener,
  matchStepAsListener,
} from "@/server/match-as-listener";
import { LOCAL_ORIGIN, signedInListener } from "../helpers/auth";
import { insertListenBrainzConnection } from "../helpers/listenbrainz";

let owner: { sessionCookie: string };
let bob: { sessionCookie: string };

function serverFnRequest(name: string, cookie?: string) {
  return new Request(`${LOCAL_ORIGIN}/_serverFn/${name}`, {
    method: name === "runMatchStep" ? "POST" : "GET",
    headers: cookie ? { Cookie: cookie } : {},
  });
}

const progressRequest = (cookie?: string) =>
  serverFnRequest("getMatchProgress", cookie);
const stepRequest = (cookie?: string) =>
  serverFnRequest("runMatchStep", cookie);

/** A Streaming History Play whose names are too long to send, so a step makes no request and doesn't wait */
async function insertTooLongPlay(listenerId: string) {
  await getDb(env)
    .insert(plays)
    .values({
      listenerId,
      kind: "listen",
      source: "streaming_history",
      listenedAt: new Date("2023-03-01T10:00:00Z"),
      artistName: "A".repeat(200),
      trackName: "B".repeat(51),
    });
}

beforeEach(async () => {
  // OWNER_EMAIL is owner@example.com in the test bindings
  owner = await signedInListener("owner");
  bob = await signedInListener("bob");
  await insertTooLongPlay("owner");
});

describe("matchProgressAsListener", () => {
  it("is the Owner's progress", async () => {
    await insertListenBrainzConnection("owner");

    expect(
      await matchProgressAsListener(progressRequest(owner.sessionCookie)),
    ).toEqual({
      ok: true,
      value: {
        plays: 1,
        matched: 0,
        notFound: 0,
        pending: 1,
        listenBrainzLinked: true,
      },
    });
  });

  it("says when the Owner hasn't linked ListenBrainz", async () => {
    expect(
      await matchProgressAsListener(progressRequest(owner.sessionCookie)),
    ).toMatchObject({
      ok: true,
      value: { plays: 1, listenBrainzLinked: false },
    });
  });

  it("refuses a signed-out visitor", async () => {
    expect(await matchProgressAsListener(progressRequest())).toEqual({
      ok: false,
      error: "not_signed_in",
    });
  });

  it("refuses anyone but the Owner", async () => {
    expect(
      await matchProgressAsListener(progressRequest(bob.sessionCookie)),
    ).toEqual({ ok: false, error: "not_owner" });
  });
});

describe("matchStepAsListener", () => {
  it("runs a step for the Owner and returns progress", async () => {
    await insertListenBrainzConnection("owner");

    expect(await matchStepAsListener(stepRequest(owner.sessionCookie))).toEqual(
      {
        ok: true,
        value: {
          plays: 1,
          matched: 0,
          notFound: 1,
          pending: 0,
          listenBrainzLinked: true,
        },
      },
    );
  });

  it("needs ListenBrainz linked", async () => {
    expect(await matchStepAsListener(stepRequest(owner.sessionCookie))).toEqual(
      { ok: false, error: "listenbrainz_not_connected" },
    );
  });

  it("refuses a signed-out visitor", async () => {
    expect(await matchStepAsListener(stepRequest())).toEqual({
      ok: false,
      error: "not_signed_in",
    });
  });

  it("refuses anyone but the Owner", async () => {
    await insertListenBrainzConnection("bob");
    await insertTooLongPlay("bob");

    expect(await matchStepAsListener(stepRequest(bob.sessionCookie))).toEqual({
      ok: false,
      error: "not_owner",
    });
  });
});
