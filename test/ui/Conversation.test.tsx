import { screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Result } from "@/core/errors";
import { type Answer, askLoom } from "@/server/conversation";
import { ConversationPage } from "@/ui/Conversation";
import { renderAt } from "../helpers/render";

// The page talks to the server through server functions, which don't run here
vi.mock("@/server/conversation", () => ({ askLoom: vi.fn() }));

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
  return renderAt("/conversation", <ConversationPage />);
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

describe("Conversation page", () => {
  it("sends the whole Conversation in the browser's time zone", async () => {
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

describe("Conversation turns", () => {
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
});
