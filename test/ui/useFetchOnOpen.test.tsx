import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Result } from "@/core/errors";
import type { ListensFetch } from "@/core/fetch-listens";
import type { TopLists } from "@/core/top-lists";
import { fetchListens, getTopLists } from "@/server/listening";
import { TopListsSection } from "@/ui/TopLists";
import { useFetchOnOpen } from "@/ui/useFetchOnOpen";
import { renderOnListeningPage } from "../helpers/render";

// The page talks to the server through server functions, which don't run here
vi.mock("@/server/listening", () => ({
  getTopLists: vi.fn(),
  fetchListens: vi.fn(),
  getListeningSummary: vi.fn(),
}));

const topLists = vi.mocked(
  getTopLists as (input: unknown) => Promise<Result<TopLists>>,
);
const fetching = vi.mocked(fetchListens as () => Promise<Result<ListensFetch>>);

const topArtist = (name: string): Result<TopLists> => ({
  ok: true,
  value: {
    artists: [
      { key: `name:${name}`, name, artist: null, listens: 1, mbid: null },
    ],
    albums: [],
    tracks: [],
  },
});

/** The Listening page's fetch and Top Lists, without the rest of the page */
function Page({ listenBrainzLinked }: { listenBrainzLinked: boolean }) {
  useFetchOnOpen(listenBrainzLinked);
  return <TopListsSection range="last_30_days" />;
}

/** A fetch that finishes only when the test says so */
function heldFetch() {
  let finish: (result: Result<ListensFetch>) => void = () => {};
  let fail: (error: Error) => void = () => {};
  fetching.mockReturnValue(
    new Promise((resolve, reject) => {
      finish = resolve;
      fail = reject;
    }),
  );
  return {
    finish: (result: Result<ListensFetch>) => finish(result),
    fail: (error: Error) => fail(error),
  };
}

describe("useFetchOnOpen", () => {
  it("reloads the Top Lists once the fetch brings new Listens", async () => {
    const fetch = heldFetch();
    topLists
      .mockResolvedValueOnce(topArtist("Radiohead"))
      .mockResolvedValue(topArtist("Big Thief"));

    renderOnListeningPage(<Page listenBrainzLinked />);
    expect(await screen.findByText("Radiohead")).toBeTruthy();
    fetch.finish({ ok: true, value: { status: "fetched", added: 3 } });

    expect(await screen.findByText("Big Thief")).toBeTruthy();
    expect(fetching).toHaveBeenCalledTimes(1);
    expect(topLists).toHaveBeenCalledTimes(2);
  });

  // A fetch that fails partway keeps the pages it got
  it("reloads the Top Lists when the fetch fails", async () => {
    const fetch = heldFetch();
    topLists
      .mockResolvedValueOnce(topArtist("Radiohead"))
      .mockResolvedValue(topArtist("Big Thief"));

    renderOnListeningPage(<Page listenBrainzLinked />);
    expect(await screen.findByText("Radiohead")).toBeTruthy();
    fetch.fail(new Error("offline"));

    expect(await screen.findByText("Big Thief")).toBeTruthy();
  });

  it("doesn't fetch without a linked ListenBrainz account", async () => {
    topLists.mockResolvedValue(topArtist("Radiohead"));

    renderOnListeningPage(<Page listenBrainzLinked={false} />);

    expect(await screen.findByText("Radiohead")).toBeTruthy();
    expect(fetching).not.toHaveBeenCalled();
    expect(topLists).toHaveBeenCalledTimes(1);
  });

  it("sends a signed-out visitor home", async () => {
    topLists.mockResolvedValue(topArtist("Radiohead"));
    fetching.mockResolvedValue({ ok: false, error: "not_signed_in" });

    const { router } = renderOnListeningPage(<Page listenBrainzLinked />);

    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});
