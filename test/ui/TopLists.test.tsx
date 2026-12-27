import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Result } from "@/core/errors";
import type { TopLists, TopRow } from "@/core/top-lists";
import { getTopLists } from "@/server/listening";
import { TopListsSection } from "@/ui/TopLists";
import { renderOnListeningPage } from "../helpers/render";

// The page talks to the server through server functions, which don't run here
vi.mock("@/server/listening", () => ({
  getTopLists: vi.fn(),
  fetchListens: vi.fn(),
  getListeningSummary: vi.fn(),
}));

const answer = vi.mocked(
  getTopLists as (input: unknown) => Promise<Result<TopLists>>,
);

const row = (
  name: string,
  listens: number,
  artist: string | null = null,
): TopRow => ({
  key: `name:${name}`,
  name,
  artist,
  listens,
  mbid: null,
});

const LISTS: TopLists = {
  artists: [row("Big Thief", 1234), row("Radiohead", 12)],
  albums: [row("Two Hands", 40, "Big Thief")],
  tracks: [row("Not", 30, "Big Thief"), row("Creep", 12, "Radiohead")],
};

/** Each table's rows as text, cell by cell, header first */
function tableRows(heading: string) {
  const card = screen
    .getByRole("heading", { name: heading })
    .closest("div.mantine-Card-root");
  if (!(card instanceof HTMLElement)) throw new Error(`No card for ${heading}`);
  return within(card)
    .queryAllByRole("row")
    .map(tr =>
      [...tr.querySelectorAll("th, td")].map(cell => cell.textContent),
    );
}

beforeEach(() => {
  answer.mockResolvedValue({ ok: true, value: LISTS });
});

describe("TopListsSection", () => {
  it("asks for the Range in the browser's time zone", async () => {
    renderOnListeningPage(<TopListsSection range="this_week" />);

    await screen.findByRole("heading", {
      name: "Top Artists · this week so far",
    });
    expect(answer).toHaveBeenCalledWith({
      data: {
        range: "this_week",
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    });
  });

  it("shows top Artists, Albums and Tracks under the Range's heading", async () => {
    renderOnListeningPage(<TopListsSection range="last_30_days" />);

    await screen.findByRole("heading", { name: "Top Artists · last 30 days" });
    expect(
      screen.getAllByRole("heading", { level: 2 }).map(h => h.textContent),
    ).toEqual([
      "Top Artists · last 30 days",
      "Top Albums · last 30 days",
      "Top Tracks · last 30 days",
    ]);
    expect(tableRows("Top Artists · last 30 days")).toEqual([
      ["#", "Artist", "Listens"],
      ["1", "Big Thief", (1234).toLocaleString()],
      ["2", "Radiohead", "12"],
    ]);
    expect(tableRows("Top Albums · last 30 days")).toEqual([
      ["#", "Album", "Artist", "Listens"],
      ["1", "Two Hands", "Big Thief", "40"],
    ]);
    expect(tableRows("Top Tracks · last 30 days")).toEqual([
      ["#", "Track", "Artist", "Listens"],
      ["1", "Not", "Big Thief", "30"],
      ["2", "Creep", "Radiohead", "12"],
    ]);
  });

  it("says so when the Range has no Listens, without empty cards", async () => {
    answer.mockResolvedValue({
      ok: true,
      value: { artists: [], albums: [], tracks: [] },
    });

    renderOnListeningPage(<TopListsSection range="last_7_days" />);

    expect(
      await screen.findByText("No Listens in the last 7 days."),
    ).toBeTruthy();
    expect(screen.queryAllByRole("heading")).toEqual([]);
  });

  it("explains an empty Albums card when none of the Listens have an album name", async () => {
    answer.mockResolvedValue({ ok: true, value: { ...LISTS, albums: [] } });

    renderOnListeningPage(<TopListsSection range="last_30_days" />);

    await screen.findByRole("heading", { name: "Top Albums · last 30 days" });
    expect(tableRows("Top Albums · last 30 days")).toEqual([]);
    expect(
      screen.getByText("None of these Listens have an album name."),
    ).toBeTruthy();
    expect(tableRows("Top Tracks · last 30 days")).toHaveLength(3);
  });

  it.each([
    [
      "an error",
      () =>
        answer.mockResolvedValue({
          ok: false,
          error: "listenbrainz_unavailable",
        }),
    ],
    ["a failed request", () => answer.mockRejectedValue(new Error("offline"))],
  ])("says it couldn't load Top Lists after %s", async (_, fail) => {
    fail();

    renderOnListeningPage(<TopListsSection range="last_30_days" />);

    expect(
      await screen.findByText("Loom couldn't load your Top Lists. Try again."),
    ).toBeTruthy();
    expect(screen.queryAllByRole("heading")).toEqual([]);
  });

  it("sends a signed-out visitor home", async () => {
    answer.mockResolvedValue({ ok: false, error: "not_signed_in" });

    const { router } = renderOnListeningPage(
      <TopListsSection range="last_30_days" />,
    );

    expect(await screen.findByText("Home")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
  });
});
