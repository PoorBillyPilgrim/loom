import { screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Result } from "@/core/errors";
import type { Exploration } from "@/core/explore";
import type { InboxItem } from "@/core/inbox";
import type { Seed } from "@/core/seeds";
import { inboxQuery } from "@/queries/inbox";
import { exploreSeed } from "@/server/explore";
import { SeedCards } from "@/ui/SeedCards";
import { renderAt } from "../helpers/render";

// The page talks to the server through server functions, which don't run here
vi.mock("@/server/explore", () => ({ exploreSeed: vi.fn() }));
vi.mock("@/server/inbox", () => ({ getInbox: vi.fn() }));

const exploring = vi.mocked(
  exploreSeed as (input: unknown) => Promise<Result<Exploration>>,
);

const SEEDS: Seed[] = [
  { spotifyId: "big-thief", name: "Big Thief", imageUrl: null },
  { spotifyId: "nirvana", name: "Nirvana", imageUrl: null },
  { spotifyId: "mitski", name: "Mitski", imageUrl: null },
];

/** An Exploration that finishes only when the test says so */
function heldExploration() {
  let finish: (result: Result<Exploration>) => void = () => {};
  exploring.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve;
    }),
  );
  return (result: Result<Exploration>) => finish(result);
}

function renderCards() {
  return renderAt("/explore", <SeedCards seeds={SEEDS} />);
}

const seedButton = (name: string) =>
  screen.findByRole("button", { name: new RegExp(`^${name}`) });

const links = () =>
  screen.queryAllByRole("link").map(link => ({
    name: link.textContent,
    href: link.getAttribute("href"),
  }));

beforeEach(() => {
  exploring.mockReset();
});

describe("Seed cards", () => {
  it("explore from the Seed clicked, by name", async () => {
    exploring.mockResolvedValue({
      ok: true,
      value: { seedName: "Big Thief", added: 20 },
    });
    renderCards();

    await userEvent.click(await seedButton("Big Thief"));

    expect(exploring.mock.calls).toEqual([[{ data: { name: "Big Thief" } }]]);
  });

  it("say how many were added, with a link to the Inbox", async () => {
    exploring.mockResolvedValue({
      ok: true,
      value: { seedName: "Big Thief", added: 20 },
    });
    renderCards();

    await userEvent.click(await seedButton("Big Thief"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Added 20 from Big Thief");
    expect(
      within(alert)
        .getByRole("link", { name: "Open Inbox" })
        .getAttribute("href"),
    ).toBe("/inbox");
  });

  it("say when nothing new was added, without a link", async () => {
    exploring.mockResolvedValue({
      ok: true,
      value: { seedName: "Big Thief", added: 0 },
    });
    renderCards();

    await userEvent.click(await seedButton("Big Thief"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Nothing new from Big Thief");
    expect(within(alert).queryByRole("link")).toBeNull();
  });

  it("say when MusicBrainz can't find the Seed", async () => {
    exploring.mockResolvedValue({ ok: false, error: "musicbrainz_no_match" });
    renderCards();

    await userEvent.click(await seedButton("Nirvana"));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't find Nirvana in MusicBrainz",
    );
  });

  it.each([
    ["spotify_needs_reconnect", "Reconnect Spotify"],
    ["spotify_not_connected", "Connect Spotify"],
  ] as const)(
    "show Explore's Spotify alert for %s, with its button",
    async (error, button) => {
      exploring.mockResolvedValue({ ok: false, error });
      renderCards();

      await userEvent.click(await seedButton("Big Thief"));

      await waitFor(() =>
        expect(links()).toContainEqual({
          name: button,
          href: "/connect/spotify",
        }),
      );
    },
  );

  it("say Spotify is busy", async () => {
    exploring.mockResolvedValue({ ok: false, error: "spotify_rate_limited" });
    renderCards();

    await userEvent.click(await seedButton("Big Thief"));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Spotify is busy. Try again in a minute.",
    );
  });

  it("say exploring failed when the request does", async () => {
    exploring.mockRejectedValue(new Error("Network down"));
    renderCards();

    await userEvent.click(await seedButton("Mitski"));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Exploring Mitski failed. Try again.",
    );
  });

  // One at a time keeps MusicBrainz at 1 request per second and spares Spotify's quota
  it("are all disabled while one explores, and show which", async () => {
    const finish = heldExploration();
    renderCards();

    await userEvent.click(await seedButton("Big Thief"));

    const buttons = screen.getAllByRole("button");
    expect(buttons.map(button => button.hasAttribute("disabled"))).toEqual([
      true,
      true,
      true,
    ]);
    expect((await seedButton("Big Thief")).textContent).toContain("Exploring…");

    finish({ ok: true, value: { seedName: "Big Thief", added: 2 } });

    await waitFor(() =>
      expect(
        screen.getAllByRole("button").map(b => b.hasAttribute("disabled")),
      ).toEqual([false, false, false]),
    );
  });

  it("mark the Inbox out of date after an Exploration", async () => {
    exploring.mockResolvedValue({
      ok: true,
      value: { seedName: "Big Thief", added: 20 },
    });
    const { queryClient } = renderCards();
    const { queryKey } = inboxQuery();
    const emptyInbox: Result<InboxItem[]> = { ok: true, value: [] };
    queryClient.setQueryData(queryKey, emptyInbox);

    await userEvent.click(await seedButton("Big Thief"));

    await waitFor(() =>
      expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true),
    );
  });

  it("send a signed-out Listener to sign in", async () => {
    exploring.mockResolvedValue({ ok: false, error: "not_signed_in" });
    renderCards();

    await userEvent.click(await seedButton("Big Thief"));

    expect(await screen.findByText("Home")).toBeTruthy();
  });
});
