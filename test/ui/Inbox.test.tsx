import { screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Result } from "@/core/errors";
import type { InboxItem } from "@/core/inbox";
import type { Sending } from "@/core/triage";
import {
  dismissRecommendation,
  getInbox,
  getNotSent,
  keepRecommendation,
  retrySendingToSpotify,
} from "@/server/inbox";
import { Inbox } from "@/ui/Inbox";
import { renderAt } from "../helpers/render";

// The page talks to the server through server functions, which don't run here
vi.mock("@/server/inbox", () => ({
  getInbox: vi.fn(),
  getNotSent: vi.fn(),
  keepRecommendation: vi.fn(),
  dismissRecommendation: vi.fn(),
  retrySendingToSpotify: vi.fn(),
}));

type Call<T> = (input: unknown) => Promise<Result<T>>;
const loadingInbox = vi.mocked(getInbox as Call<InboxItem[]>);
const loadingNotSent = vi.mocked(getNotSent as Call<InboxItem[]>);
const keeping = vi.mocked(keepRecommendation as Call<Sending>);
const dismissing = vi.mocked(dismissRecommendation as Call<void>);
const retrying = vi.mocked(retrySendingToSpotify as Call<Sending>);

const reason = (seedName: string) => ({
  source: "listenbrainz" as const,
  seedMbid: `mbid:${seedName}`,
  seedName,
  addedAt: new Date("2026-11-25T12:00:00Z"),
});

const PHOEBE: InboxItem = {
  mbid: "mbid:phoebe-bridgers",
  name: "Phoebe Bridgers",
  spotifyId: "spotify:phoebe",
  reasons: [reason("Mitski")],
};
const ANGEL: InboxItem = {
  mbid: "mbid:angel-olsen",
  name: "Angel Olsen",
  spotifyId: "spotify:angel",
  reasons: [reason("Big Thief")],
};
// Arrives from another Exploration while a Keep or Dismiss waits on the server
const WAXAHATCHEE: InboxItem = {
  mbid: "mbid:waxahatchee",
  name: "Waxahatchee",
  spotifyId: "spotify:waxahatchee",
  reasons: [reason("Big Thief")],
};

// What the server holds. Each load of the page's queries reads it afresh
let server: { inbox: InboxItem[]; notSent: InboxItem[] };

/** A server call that finishes only when the test says so */
function held<T>(mock: ReturnType<typeof vi.mocked<Call<T>>>) {
  let finish: (result: Result<T>) => void = () => {};
  mock.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve;
    }),
  );
  return (result: Result<T>) => finish(result);
}

const notSentSection = () =>
  screen.queryByRole("region", { name: "Not sent to Spotify" });

/** Names of the Inbox's cards, leaving out the Not sent section */
function inboxNames() {
  const section = notSentSection();
  return screen
    .queryAllByRole("listitem", { name: /.+/ })
    .filter(row => !section?.contains(row))
    .map(row => row.getAttribute("aria-label"));
}

function notSentNames() {
  const section = notSentSection();
  if (!section) return [];
  return within(section)
    .queryAllByRole("listitem", { name: /.+/ })
    .map(row => row.getAttribute("aria-label"));
}

const alertTexts = () =>
  screen.queryAllByRole("alert").map(alert => alert.textContent);

function inboxButton(name: string, label: "Keep" | "Dismiss") {
  const card = screen
    .getAllByRole("listitem", { name })
    .find(row => !notSentSection()?.contains(row));
  if (!card) throw new Error(`No Inbox card for ${name}`);
  return within(card).getByRole("button", { name: label });
}

function retryButton(name: string) {
  const section = notSentSection();
  if (!section) throw new Error("No Not sent to Spotify section");
  return within(within(section).getByRole("listitem", { name })).getByRole(
    "button",
    { name: "Retry" },
  );
}

async function renderInbox() {
  renderAt("/inbox", <Inbox />);
  await waitFor(() =>
    expect(inboxNames().length + notSentNames().length).toBeGreaterThan(0),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  server = { inbox: [PHOEBE, ANGEL], notSent: [] };
  loadingInbox.mockImplementation(() =>
    Promise.resolve({ ok: true, value: server.inbox }),
  );
  loadingNotSent.mockImplementation(() =>
    Promise.resolve({ ok: true, value: server.notSent }),
  );
});

describe("Keep and Dismiss", () => {
  it("Keep takes the card out before the server answers, and keeps that Artist", async () => {
    const finish = held(keeping);
    await renderInbox();

    await userEvent.click(inboxButton("Phoebe Bridgers", "Keep"));

    expect(inboxNames()).toEqual(["Angel Olsen"]);
    expect(keeping.mock.calls).toEqual([
      [{ data: { mbid: "mbid:phoebe-bridgers" } }],
    ]);

    server.inbox = [ANGEL, WAXAHATCHEE];
    finish({ ok: true, value: { sent: true } });

    await waitFor(() =>
      expect(inboxNames()).toEqual(["Angel Olsen", "Waxahatchee"]),
    );
    expect(alertTexts()).toEqual([]);
  });

  it("Dismiss takes the card out before the server answers, and dismisses that Artist", async () => {
    const finish = held(dismissing);
    await renderInbox();

    await userEvent.click(inboxButton("Angel Olsen", "Dismiss"));

    expect(inboxNames()).toEqual(["Phoebe Bridgers"]);
    expect(dismissing.mock.calls).toEqual([
      [{ data: { mbid: "mbid:angel-olsen" } }],
    ]);

    server.inbox = [PHOEBE, WAXAHATCHEE];
    finish({ ok: true, value: undefined });

    await waitFor(() =>
      expect(inboxNames()).toEqual(["Phoebe Bridgers", "Waxahatchee"]),
    );
    expect(alertTexts()).toEqual([]);
  });

  it("puts the card back in its place, with a message, when Keeping fails", async () => {
    keeping.mockRejectedValue(new Error("The dev server stopped"));
    await renderInbox();

    await userEvent.click(inboxButton("Phoebe Bridgers", "Keep"));

    await waitFor(() =>
      expect(alertTexts()).toEqual([
        "Keeping Phoebe Bridgers failed. Try again.",
      ]),
    );
    expect(inboxNames()).toEqual(["Phoebe Bridgers", "Angel Olsen"]);
  });

  it("says Dismissing failed when the server can't find the Recommendation", async () => {
    dismissing.mockResolvedValue({
      ok: false,
      error: "recommendation_not_found",
    });
    await renderInbox();

    await userEvent.click(inboxButton("Angel Olsen", "Dismiss"));

    await waitFor(() =>
      expect(alertTexts()).toEqual([
        "Dismissing Angel Olsen failed. Try again.",
      ]),
    );
  });

  it("doesn't bring back a card still being Kept when another card's Dismiss fails", async () => {
    held(keeping);
    dismissing.mockRejectedValue(new Error("The dev server stopped"));
    await renderInbox();

    await userEvent.click(inboxButton("Phoebe Bridgers", "Keep"));
    await userEvent.click(inboxButton("Angel Olsen", "Dismiss"));

    await waitFor(() =>
      expect(alertTexts()).toEqual([
        "Dismissing Angel Olsen failed. Try again.",
      ]),
    );
    expect(inboxNames()).toEqual(["Angel Olsen"]);
  });

  it("sends a signed-out Listener home", async () => {
    keeping.mockResolvedValue({ ok: false, error: "not_signed_in" });
    await renderInbox();

    await userEvent.click(inboxButton("Phoebe Bridgers", "Keep"));

    await waitFor(() => expect(screen.queryByText("Home")).not.toBeNull());
  });
});

describe("Not sent to Spotify", () => {
  it("lists a Kept Artist Spotify refused, with Spotify's message, and leaves the card out", async () => {
    keeping.mockImplementation(() => {
      server = { inbox: [ANGEL], notSent: [PHOEBE] };
      return Promise.resolve({
        ok: true,
        value: { sent: false, error: "spotify_unavailable" },
      });
    });
    await renderInbox();

    await userEvent.click(inboxButton("Phoebe Bridgers", "Keep"));

    await waitFor(() => expect(notSentNames()).toEqual(["Phoebe Bridgers"]));
    expect(inboxNames()).toEqual(["Angel Olsen"]);
    expect(alertTexts()).toEqual([
      "Spotify isn't responding. Try again later.",
    ]);
  });

  it("Retry sends the Artist again, and the section goes once nothing is unsent", async () => {
    server = { inbox: [ANGEL], notSent: [PHOEBE] };
    retrying.mockImplementation(() => {
      server.notSent = [];
      return Promise.resolve({ ok: true, value: { sent: true } });
    });
    await renderInbox();

    await userEvent.click(retryButton("Phoebe Bridgers"));

    expect(retrying.mock.calls).toEqual([
      [{ data: { mbid: "mbid:phoebe-bridgers" } }],
    ]);
    await waitFor(() => expect(notSentSection()).toBeNull());
    expect(inboxNames()).toEqual(["Angel Olsen"]);
  });

  it("keeps the row and shows Spotify's way out when Retry fails again", async () => {
    server = { inbox: [ANGEL], notSent: [PHOEBE] };
    retrying.mockResolvedValue({
      ok: true,
      value: { sent: false, error: "spotify_needs_reconnect" },
    });
    await renderInbox();

    await userEvent.click(retryButton("Phoebe Bridgers"));

    await waitFor(() =>
      expect(
        screen
          .queryByRole("link", { name: "Reconnect Spotify" })
          ?.getAttribute("href"),
      ).toBe("/connect/spotify"),
    );
    expect(notSentNames()).toEqual(["Phoebe Bridgers"]);
  });

  it("says sending failed when the Retry itself fails", async () => {
    server = { inbox: [ANGEL], notSent: [PHOEBE] };
    retrying.mockRejectedValue(new Error("The dev server stopped"));
    await renderInbox();

    await userEvent.click(retryButton("Phoebe Bridgers"));

    await waitFor(() =>
      expect(alertTexts()).toEqual([
        "Sending Phoebe Bridgers to Spotify failed. Try again.",
      ]),
    );
    expect(notSentNames()).toEqual(["Phoebe Bridgers"]);
  });
});
