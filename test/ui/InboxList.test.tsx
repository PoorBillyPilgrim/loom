import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { InboxItem } from "@/core/inbox";
import { InboxList } from "@/ui/InboxList";
import { renderAt } from "../helpers/render";

const reason = (seedName: string) => ({
  source: "listenbrainz" as const,
  seedMbid: `mbid:${seedName}`,
  seedName,
  addedAt: new Date("2026-11-25T12:00:00Z"),
});

const ITEMS: InboxItem[] = [
  {
    mbid: "mbid:phoebe-bridgers",
    name: "Phoebe Bridgers",
    spotifyId: "spotify:phoebe",
    reasons: [reason("Mitski"), reason("Big Thief")],
  },
  {
    mbid: "mbid:angel-olsen",
    name: "Angel Olsen",
    spotifyId: null,
    reasons: [reason("Big Thief")],
  },
];

function rows() {
  return screen.getAllByRole("listitem", { name: /.+/ }).map(row => ({
    name: row.getAttribute("aria-label"),
    reasons: within(row)
      .queryAllByText(/^ListenBrainz: /)
      .map(text => text.textContent),
    notOnSpotify: within(row).queryByText("Not on Spotify") !== null,
  }));
}

describe("Inbox list", () => {
  it("shows each Recommendation with its Reasons, in the order given", async () => {
    renderAt(
      "/inbox",
      <InboxList items={ITEMS} onKeep={() => {}} onDismiss={() => {}} />,
    );
    await screen.findByText("Phoebe Bridgers");

    expect(rows()).toEqual([
      {
        name: "Phoebe Bridgers",
        reasons: [
          "ListenBrainz: similar to Mitski",
          "ListenBrainz: similar to Big Thief",
        ],
        notOnSpotify: false,
      },
      {
        name: "Angel Olsen",
        reasons: ["ListenBrainz: similar to Big Thief"],
        notOnSpotify: true,
      },
    ]);
  });

  it("says how to fill an empty Inbox", async () => {
    renderAt(
      "/inbox",
      <InboxList items={[]} onKeep={() => {}} onDismiss={() => {}} />,
    );

    expect((await screen.findByText(/Your Inbox is empty/)).textContent).toBe(
      "Your Inbox is empty. Explore from a Seed to fill it.",
    );
  });
});
