import { describe, expect, it } from "vitest";
import type { LoomErrorCode } from "@/core/errors";
import { explorationFailed, explorationMessage } from "@/ui/exploration";

const explored = (seedName: string, added: number) =>
  ({ ok: true, value: { seedName, added } }) as const;

const failed = (error: LoomErrorCode) => ({ ok: false, error }) as const;

describe("The message after an Exploration", () => {
  it("counts what was added, with a way to the Inbox", () => {
    expect(explorationMessage("Big Thief", explored("Big Thief", 20))).toEqual({
      color: "green",
      text: "Added 20 from Big Thief",
      toInbox: true,
    });
    expect(
      explorationMessage("Big Thief", explored("Big Thief", 1))?.text,
    ).toBe("Added 1 from Big Thief");
  });

  // Chat will report these messages, and its model never sees Spotify data (ADR 0011)
  it("names the Seed as MusicBrainz does, not as clicked", () => {
    expect(
      explorationMessage("big thief", explored("Big Thief", 3))?.text,
    ).toBe("Added 3 from Big Thief");
  });

  it("says nothing new when nothing was added", () => {
    expect(explorationMessage("Big Thief", explored("Big Thief", 0))).toEqual({
      color: "gray",
      text: "Nothing new from Big Thief",
      toInbox: false,
    });
  });

  it("names the clicked Seed when MusicBrainz can't find it", () => {
    expect(
      explorationMessage("Nirvana", failed("musicbrainz_no_match")),
    ).toEqual({
      color: "yellow",
      text: "Couldn't find Nirvana in MusicBrainz",
      toInbox: false,
    });
  });

  it.each<[LoomErrorCode, string]>([
    [
      "musicbrainz_unavailable",
      "MusicBrainz isn't responding. Try again later.",
    ],
    [
      "listenbrainz_rate_limited",
      "ListenBrainz is busy. Try again in a minute.",
    ],
    [
      "listenbrainz_unavailable",
      "ListenBrainz isn't responding. Try again later.",
    ],
    ["spotify_rate_limited", "Spotify is busy. Try again in a minute."],
    ["spotify_unavailable", "Spotify isn't responding. Try again later."],
    [
      "spotify_quota_exceeded",
      "Loom has used up its Spotify quota for now. Try again later.",
    ],
    [
      "spotify_needs_reconnect",
      "Spotify's access to your account ran out after 6 months. Reconnect it on the Connections page.",
    ],
    ["spotify_not_connected", "Connect Spotify to explore."],
  ])("explains %s", (error, text) => {
    expect(explorationMessage("Big Thief", failed(error))).toEqual({
      color: "red",
      text,
      toInbox: false,
    });
  });

  it("says exploring failed for an error Explore never expects", () => {
    expect(explorationMessage("Big Thief", failed("not_owner"))).toEqual({
      color: "red",
      text: "Exploring Big Thief failed. Try again.",
      toInbox: false,
    });
  });

  it("is nothing once the Listener is signed out, since they're sent to sign in", () => {
    expect(explorationMessage("Big Thief", failed("not_signed_in"))).toBeNull();
  });

  it("says exploring failed when the request does", () => {
    expect(explorationFailed("Big Thief")).toEqual({
      color: "red",
      text: "Exploring Big Thief failed. Try again.",
      toInbox: false,
    });
  });
});
