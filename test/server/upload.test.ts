import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { plays } from "@/db/schema";
import { uploadedFiles } from "@/server/upload";
import { uploadAsListener } from "@/server/upload-as-listener";
import { LOCAL_ORIGIN, signedInListener } from "../helpers/auth";
import {
  AUDIO_2014,
  AUDIO_2023,
  BASIC_HISTORY,
} from "../helpers/streaming-history";

let owner: { sessionCookie: string };
let bob: { sessionCookie: string };

function serverFnRequest(cookie?: string) {
  return new Request(`${LOCAL_ORIGIN}/_serverFn/uploadStreamingHistory`, {
    method: "POST",
    headers: cookie ? { Cookie: cookie } : {},
  });
}

function asFile({ name, text }: { name: string; text: string }) {
  return new File([text], name, { type: "application/json" });
}

function playsOf(listenerId: string) {
  return getDb(env)
    .select()
    .from(plays)
    .where(eq(plays.listenerId, listenerId));
}

beforeEach(async () => {
  // OWNER_EMAIL is owner@example.com in the test bindings
  owner = await signedInListener("owner");
  bob = await signedInListener("bob");
});

describe("uploadedFiles", () => {
  it("is every file sent as files", () => {
    const form = new FormData();
    form.append("files", asFile(AUDIO_2023));
    form.append("files", asFile(AUDIO_2014));
    form.append("note", "not a file");
    form.append("files", "not a file either");

    expect(uploadedFiles(form).map(file => file.name)).toEqual([
      "Streaming_History_Audio_2023.json",
      "Streaming_History_Audio_2014-2016.json",
    ]);
  });

  it("refuses anything that isn't a form", () => {
    expect(() => uploadedFiles({ files: [] } as unknown as FormData)).toThrow();
  });
});

describe("uploadAsListener", () => {
  it("imports the Owner's files", async () => {
    const result = await uploadAsListener(
      serverFnRequest(owner.sessionCookie),
      [asFile(AUDIO_2023), asFile(AUDIO_2014)],
    );

    expect(result).toEqual({
      ok: true,
      value: {
        ok: true,
        listensAdded: 3,
        skipsAdded: 1,
        alreadyInLoom: 0,
        first: new Date("2014-06-01T09:00:00Z"),
        last: new Date("2023-03-01T10:03:50.001Z"),
      },
    });
    expect(await playsOf("owner")).toHaveLength(4);
  });

  it("passes on a refused file", async () => {
    expect(
      await uploadAsListener(serverFnRequest(owner.sessionCookie), [
        asFile(BASIC_HISTORY),
      ]),
    ).toEqual({
      ok: true,
      value: {
        ok: false,
        file: "StreamingHistory_music_0.json",
        reason: "basic_history",
      },
    });
  });

  it("refuses another Listener", async () => {
    expect(
      await uploadAsListener(serverFnRequest(bob.sessionCookie), [
        asFile(AUDIO_2023),
      ]),
    ).toEqual({ ok: false, error: "not_owner" });
    expect(await playsOf("bob")).toEqual([]);
  });

  it("refuses a request without a session", async () => {
    expect(
      await uploadAsListener(serverFnRequest(), [asFile(AUDIO_2023)]),
    ).toEqual({ ok: false, error: "not_signed_in" });
    expect(await playsOf("owner")).toEqual([]);
  });
});
