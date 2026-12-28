import { screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";
import type { Result } from "@/core/errors";
import { type Answer, askLoom } from "@/server/chat";
import { ChatPage } from "@/ui/Chat";
import { renderAt } from "../helpers/render";

// The page talks to the server through server functions, which don't run here
vi.mock("@/server/chat", () => ({ askLoom: vi.fn() }));

const asking = vi.mocked(
  askLoom as (input: unknown) => Promise<Result<Answer>>,
);

const answered = (answer: Partial<Answer> & { text: string }) =>
  ({
    ok: true,
    value: { toolCalls: [], ...answer },
  }) satisfies Result<Answer>;

/** An answer that arrives only when the test says so */
function heldAnswer() {
  let finish: (result: Result<Answer>) => void = () => {};
  let fail: (error: Error) => void = () => {};
  asking.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      finish = resolve;
      fail = reject;
    }),
  );
  return {
    finish: (result: Result<Answer>) => finish(result),
    fail: (error: Error) => fail(error),
  };
}

function renderPage() {
  return renderAt("/chat", <ChatPage />);
}

async function ask(question: string) {
  await userEvent.type(
    await screen.findByRole("textbox", { name: "Ask Loom" }),
    `${question}{Enter}`,
  );
}

const status = () => screen.getByRole("status").textContent;

/** Each question and answer as screen readers hear it, label first */
const turns = () =>
  screen
    .queryAllByText(/^(You asked|Loom answered)$/)
    .map(label => label.parentElement?.textContent ?? "");

describe("Chat page", () => {
  it("is titled Chat", async () => {
    renderPage();

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(
      "Chat",
    );
  });

  it("sends the whole Chat in the browser's time zone", async () => {
    asking
      .mockResolvedValueOnce(answered({ text: "Big Thief." }))
      .mockResolvedValueOnce(answered({ text: "Radiohead." }));
    renderPage();

    await ask("Who did I listen to most this month?");
    await screen.findByText("Big Thief.");
    await ask("And last month?");
    await screen.findByText("Radiohead.");

    expect(asking).toHaveBeenLastCalledWith({
      data: {
        messages: [
          { role: "user", content: "Who did I listen to most this month?" },
          { role: "assistant", content: "Big Thief." },
          { role: "user", content: "And last month?" },
        ],
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    });
  });

  it("shows the question, then the answer with its notice and tool-call labels", async () => {
    asking.mockResolvedValueOnce(
      answered({
        text: "Big Thief, with 40 Listens.",
        notice: "Couldn't fetch new Listens.",
        toolCalls: [
          {
            label: "Top Artists, last 30 days",
            rows: [{ name: "Big Thief", listens: 40, mbid: null }],
          },
        ],
      }),
    );
    renderPage();

    await ask("Who did I listen to most?");

    expect(await screen.findByText("Big Thief, with 40 Listens.")).toBeTruthy();
    expect(screen.getByText("Who did I listen to most?")).toBeTruthy();
    expect(screen.getByText("Couldn't fetch new Listens.")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Top Artists, last 30 days" }),
    ).toBeTruthy();
  });

  it('says "Thinking…" to screen readers until the answer arrives', async () => {
    const answer = heldAnswer();
    renderPage();

    await ask("Who did I listen to most?");
    expect(status()).toBe("Thinking…");

    answer.finish(answered({ text: "Big Thief." }));
    await screen.findByText("Big Thief.");
    expect(status()).toBe("");
  });

  it.each([
    [
      "fails",
      () =>
        asking.mockResolvedValueOnce({
          ok: false,
          error: "ollama_unavailable",
        }),
    ],
    ["errors", () => asking.mockRejectedValueOnce(new Error("offline"))],
  ])(
    'shows "Loom couldn\'t answer that." when the server %s',
    async (_, reply) => {
      reply();
      renderPage();

      await ask("Who did I listen to most?");

      expect(
        await screen.findByText("Loom couldn't answer that."),
      ).toBeTruthy();
    },
  );

  it("goes home when the Listener isn't signed in", async () => {
    asking.mockResolvedValueOnce({ ok: false, error: "not_signed_in" });
    const { router } = renderPage();

    await ask("Who did I listen to most?");

    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("sends nothing on a second Enter while Loom thinks", async () => {
    heldAnswer();
    renderPage();

    await ask("Who did I listen to most?");
    await userEvent.keyboard("{Enter}");

    expect(asking).toHaveBeenCalledTimes(1);
  });

  it('shows the "Ask about your listening" hint only until the first question', async () => {
    heldAnswer();
    renderPage();

    expect(await screen.findByText(/^Ask about your listening/)).toBeTruthy();
    await ask("Who did I listen to most?");

    expect(screen.queryByText(/^Ask about your listening/)).toBeNull();
  });
});

describe("Chat turns", () => {
  it("labels each question and answer for screen readers, in order", async () => {
    asking
      .mockResolvedValueOnce(answered({ text: "Big Thief." }))
      .mockResolvedValueOnce(answered({ text: "Radiohead." }));
    renderPage();

    await ask("Who did I listen to most this month?");
    await screen.findByText("Big Thief.");
    await ask("And last month?");
    await screen.findByText("Radiohead.");

    expect(turns()).toEqual([
      "You askedWho did I listen to most this month?",
      "Loom answeredBig Thief.",
      "You askedAnd last month?",
      "Loom answeredRadiohead.",
    ]);
  });

  it("shows the notice, the answer text, then the tool calls, in that order", async () => {
    asking.mockResolvedValueOnce(
      answered({
        text: "Big Thief, with 40 Listens.",
        notice: "Couldn't fetch new Listens.",
        toolCalls: [
          {
            label: "Top Artists, last 30 days",
            rows: [{ name: "Big Thief", listens: 40, mbid: null }],
          },
        ],
      }),
    );
    renderPage();

    await ask("Who did I listen to most?");
    await screen.findByText("Big Thief, with 40 Listens.");

    expect(turns()).toEqual([
      "You askedWho did I listen to most?",
      expect.stringMatching(
        /^Loom answeredCouldn't fetch new Listens\.Big Thief, with 40 Listens\.Top Artists, last 30 days/,
      ),
    ]);
  });

  it("labels only the question while Loom thinks", async () => {
    heldAnswer();
    renderPage();

    await ask("Who did I listen to most?");

    expect(turns()).toEqual(["You askedWho did I listen to most?"]);
  });

  it("labels a couldn't-answer reply like any answer", async () => {
    asking.mockResolvedValueOnce({ ok: false, error: "ollama_unavailable" });
    renderPage();

    await ask("Who did I listen to most?");
    await screen.findByText("Loom couldn't answer that.");

    expect(turns()).toEqual([
      "You askedWho did I listen to most?",
      "Loom answeredLoom couldn't answer that.",
    ]);
  });
  it("renders Loom's answer as Markdown, and leaves the question and notice as typed", async () => {
    asking.mockResolvedValueOnce(
      answered({
        text: "**Geese**",
        notice: "Couldn't fetch **new** Listens.",
      }),
    );
    renderPage();

    await ask("Who's **top**?");
    await waitFor(() => expect(turns()).toHaveLength(2));

    expect(turns()).toEqual([
      "You askedWho's **top**?",
      "Loom answeredCouldn't fetch **new** Listens.Geese",
    ]);
    expect(screen.getByText("Geese").tagName).toBe("STRONG");
  });

  it("sends the model its earlier answers word for word, Markdown included", async () => {
    asking
      .mockResolvedValueOnce(answered({ text: "**Geese**, then *Radiohead*." }))
      .mockResolvedValueOnce(answered({ text: "Big Thief." }));
    renderPage();

    await ask("Who did I listen to most?");
    await waitFor(() => expect(turns()).toHaveLength(2));
    await ask("And last month?");
    await screen.findByText("Big Thief.");

    expect(asking).toHaveBeenLastCalledWith({
      data: {
        messages: [
          { role: "user", content: "Who did I listen to most?" },
          { role: "assistant", content: "**Geese**, then *Radiohead*." },
          { role: "user", content: "And last month?" },
        ],
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    });
  });
});

describe("Chat scrolling and focus", () => {
  // happy-dom lays nothing out, so scrolling does nothing but can be watched
  let scroll: MockInstance<Element["scrollIntoView"]>;

  beforeEach(() => {
    scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  });

  afterEach(() => {
    scroll.mockRestore();
  });

  /** The element last scrolled into view, and how */
  const lastScroll = () => ({
    text: (scroll.mock.contexts.at(-1) as Element | undefined)?.textContent,
    options: scroll.mock.lastCall?.[0],
  });

  const askLoomInput = () => screen.getByRole("textbox", { name: "Ask Loom" });

  // Clicking Send leaves focus on the button, away from Ask Loom
  const askWithSend = async (question: string) => {
    await userEvent.type(
      await screen.findByRole("textbox", { name: "Ask Loom" }),
      question,
    );
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
  };

  it("scrolls the new question into view when sent", async () => {
    heldAnswer();
    renderPage();

    await ask("Who did I listen to most?");

    expect(lastScroll()).toEqual({
      text: "You askedWho did I listen to most?",
      options: { block: "start" },
    });
  });

  it("scrolls to the start of the answer when it arrives", async () => {
    const answer = heldAnswer();
    renderPage();

    await ask("Who did I listen to most?");
    answer.finish(answered({ text: "Big Thief." }));
    await screen.findByText("Big Thief.");

    await waitFor(() =>
      expect(lastScroll()).toEqual({
        text: "Loom answeredBig Thief.",
        options: { block: "start" },
      }),
    );
  });

  it("returns focus to Ask Loom when the answer arrives", async () => {
    const answer = heldAnswer();
    renderPage();

    await askWithSend("Who did I listen to most?");
    answer.finish(answered({ text: "Big Thief." }));
    await screen.findByText("Big Thief.");

    await waitFor(() => expect(document.activeElement).toBe(askLoomInput()));
  });

  it("returns focus to Ask Loom when Loom can't answer", async () => {
    const answer = heldAnswer();
    renderPage();

    await askWithSend("Who did I listen to most?");
    answer.fail(new Error("offline"));
    await screen.findByText("Loom couldn't answer that.");

    await waitFor(() => expect(document.activeElement).toBe(askLoomInput()));
  });

  it("doesn't focus Ask Loom before the first question", async () => {
    renderPage();

    await screen.findByRole("textbox", { name: "Ask Loom" });

    expect(document.activeElement).toBe(document.body);
  });
});
