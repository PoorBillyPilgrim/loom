import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { LoomContext } from "@/core/context";
import { isOwner, ownerListenerId } from "@/core/owner";
import { getDb } from "@/db/client";
import { insertListener } from "../helpers/auth";

const NOW = new Date("2026-12-19T12:00:00Z");

function envWithOwner(ownerEmail: string): Env {
  return { ...env, OWNER_EMAIL: ownerEmail };
}

function context(listenerId: string, ownerEmail: string) {
  return {
    db: getDb(env),
    env: envWithOwner(ownerEmail),
    listenerId,
    now: NOW,
  } satisfies LoomContext;
}

beforeEach(async () => {
  // insertListener gives each Listener the email <id>@example.com
  await insertListener("alice", NOW);
  await insertListener("bob", NOW);
});

describe("ownerListenerId", () => {
  it("is the Listener whose email is OWNER_EMAIL", async () => {
    expect(
      await ownerListenerId(getDb(env), envWithOwner("bob@example.com")),
    ).toBe("bob");
  });

  it("is null when OWNER_EMAIL isn't set", async () => {
    expect(await ownerListenerId(getDb(env), envWithOwner(""))).toBe(null);
  });

  it("is null when no Listener has that email", async () => {
    expect(
      await ownerListenerId(getDb(env), envWithOwner("carol@example.com")),
    ).toBe(null);
  });
});

describe("isOwner", () => {
  it("is true for the Owner", async () => {
    expect(await isOwner(context("alice", "alice@example.com"))).toBe(true);
  });

  it("is false for another Listener", async () => {
    expect(await isOwner(context("bob", "alice@example.com"))).toBe(false);
  });

  it("is false for everyone when OWNER_EMAIL isn't set", async () => {
    expect(await isOwner(context("alice", ""))).toBe(false);
  });
});
