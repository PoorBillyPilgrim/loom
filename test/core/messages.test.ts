import { describe, expect, it } from "vitest";
import { MESSAGES, messageFor } from "@/core/messages";

describe("messageFor", () => {
  it("gives the plain message for an error the Listener sees", () => {
    expect(messageFor("listenbrainz_rate_limited")).toBe(
      MESSAGES.listenbrainz_rate_limited,
    );
    expect(messageFor("listenbrainz_account_not_found")).toBe(
      "Loom can't find your ListenBrainz account. Link it again on the Connections page.",
    );
  });

  it("gives nothing for an error without a plain message", () => {
    expect(messageFor("not_owner")).toBeUndefined();
  });
});
