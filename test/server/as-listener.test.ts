import { describe, expect, it } from "vitest";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { asListener } from "@/server/as-listener";
import { LOCAL_ORIGIN, signedInListener } from "../helpers/auth";

function pageRequest(cookie?: string) {
  return new Request(`${LOCAL_ORIGIN}/connections`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
}

describe("Running a core operation as the signed-in Listener", () => {
  it("runs as the Listener whose Google sign-in session the request carries", async () => {
    const { sessionCookie } = await signedInListener("alice");

    const result = await asListener(pageRequest(sessionCookie), ctx =>
      Promise.resolve(ctx.listenerId),
    );

    expect(result).toEqual({ ok: true, value: "alice" });
  });

  it("never mixes up two signed-in Listeners", async () => {
    const alice = await signedInListener("alice");
    const bob = await signedInListener("bob");
    const whoAmI = (ctx: LoomContext) => Promise.resolve(ctx.listenerId);

    expect(await asListener(pageRequest(bob.sessionCookie), whoAmI)).toEqual({
      ok: true,
      value: "bob",
    });
    expect(await asListener(pageRequest(alice.sessionCookie), whoAmI)).toEqual({
      ok: true,
      value: "alice",
    });
  });

  it.each([
    ["no session cookie", undefined],
    ["an unknown session", "loom_session=not-a-real-session"],
  ])(
    "answers not_signed_in for %s, without running the operation",
    async (_, cookie) => {
      await signedInListener("alice");
      let ran = false;

      const result = await asListener(pageRequest(cookie), () => {
        ran = true;
        return Promise.resolve("ran");
      });

      expect(result).toEqual({ ok: false, error: "not_signed_in" });
      expect(ran).toBe(false);
    },
  );

  it("turns an error the Listener should see into its code", async () => {
    const { sessionCookie } = await signedInListener("alice");

    const result = await asListener(pageRequest(sessionCookie), () =>
      Promise.reject(new LoomError("listenbrainz_rate_limited")),
    );

    expect(result).toEqual({ ok: false, error: "listenbrainz_rate_limited" });
  });
});
