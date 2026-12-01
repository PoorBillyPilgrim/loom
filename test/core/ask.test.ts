import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { ask } from "@/core/ask";
import { connectListenBrainz } from "@/core/connections";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { MESSAGES } from "@/core/messages";
import { getDb } from "@/db/client";
import artistStats from "../fixtures/listenbrainz/stats/artists.json";
import validToken from "../fixtures/listenbrainz/validate-token-valid.json";
import noToolCall from "../fixtures/ollama/no-tool-call/1.json";
import oneToolCall1 from "../fixtures/ollama/one-tool-call/1.json";
import oneToolCall2 from "../fixtures/ollama/one-tool-call/2.json";
import twoToolCalls1 from "../fixtures/ollama/two-tool-calls/1.json";
import twoToolCalls2 from "../fixtures/ollama/two-tool-calls/2.json";
import twoToolCalls3 from "../fixtures/ollama/two-tool-calls/3.json";
import { insertListener } from "../helpers/auth";
import {
  type OllamaRequest,
  ollamaReplies,
  ollamaRespondsWith,
} from "../helpers/ollama";
import { insertSpotifyConnection } from "../helpers/spotify";
import { network } from "../network";

// 21:00 on Sunday 29 November in Los Angeles, 05:00 on Monday 30 November in London
const NOW = new Date("2026-11-30T05:00:00Z");
const TIME_ZONE = "America/Los_Angeles";
const TOKEN = "6f1d2c3b-0a9e-4b8d-9c7f-1e2d3c4b5a69";
// The username in validate-token-valid.json
const USERNAME = "loom-listener";
const QUESTION = {
  role: "user",
  content: "Who have I listened to most this month?",
} as const;

// artists.json, as the model should see it
const ARTIST_ROWS = [
  {
    name: "Big Thief",
    mbid: "f2f1f2a5-31c5-4ba1-a6d2-3e2b8b5b6a01",
    listenCount: 52,
  },
  {
    name: "Adrianne Lenker",
    mbid: "4c3d5a7e-9b2f-4e61-8d0a-7f1e2c3b4a52",
    listenCount: 31,
  },
  { name: "Wednesday", mbid: null, listenCount: 18 },
];

let statsRequests: {
  path: string;
  range: string | null;
  count: string | null;
  authorization: string | null;
}[];

function context(listenerId = "alice", overrides: Partial<Env> = {}) {
  return {
    db: getDb(env),
    env: { ...env, ...overrides },
    listenerId,
    now: NOW,
  } satisfies LoomContext;
}

function listenBrainzServesStats(body: object) {
  network.use(
    http.get(
      "https://api.listenbrainz.org/1/stats/user/:username/artists",
      ({ request }) => {
        const url = new URL(request.url);
        statsRequests.push({
          path: url.pathname,
          range: url.searchParams.get("range"),
          count: url.searchParams.get("count"),
          authorization: request.headers.get("Authorization"),
        });
        return HttpResponse.json(body);
      },
    ),
  );
}

function toolMessages(request: OllamaRequest) {
  return request.messages.filter(message => message.role === "tool");
}

beforeEach(async () => {
  statsRequests = [];
  await insertListener("alice", NOW);
  await insertListener("bob", NOW);
  network.use(
    http.get("https://api.listenbrainz.org/1/validate-token", () =>
      HttpResponse.json(validToken),
    ),
  );
  await connectListenBrainz(context("alice"), TOKEN);
  listenBrainzServesStats(artistStats);
});

describe("Asking without a tool call", () => {
  it("answers with the model's reply", async () => {
    ollamaReplies([noToolCall]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(result.answer).toBe(noToolCall.message.content);
    expect(result.toolCalls).toEqual([]);
  });

  it("sends the Conversation to the configured model, with thinking off and a set context length", async () => {
    const requests = ollamaReplies([noToolCall]);

    await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.model).toBe("qwen3.6:35b-a3b");
    expect(request.think).toBe(false);
    expect(request.stream).toBe(false);
    expect(request.options.num_ctx).toBe(32768);
    expect(request.messages[0].role).toBe("system");
    expect(request.messages.slice(1)).toEqual([QUESTION]);
  });

  it("uses another model when the run overrides it", async () => {
    const requests = ollamaReplies([noToolCall]);

    await ask(
      context("alice", { OLLAMA_MODEL: "gemma4:27b" }),
      [QUESTION],
      TIME_ZONE,
    );

    expect(requests[0].model).toBe("gemma4:27b");
  });

  it("offers the top Artists, Albums and Tracks tools, each taking one of ListenBrainz's ranges", async () => {
    const requests = ollamaReplies([noToolCall]);

    await ask(context(), [QUESTION], TIME_ZONE);

    const { tools } = requests[0];
    expect(tools.map(tool => tool.function.name)).toEqual([
      "top_artists",
      "top_albums",
      "top_tracks",
    ]);
    for (const tool of tools) {
      expect(tool.type).toBe("function");
      expect(tool.function.description).not.toBe("");
      expect(tool.function.parameters).toMatchObject({
        type: "object",
        required: ["range"],
      });
      const { range } = (
        tool.function.parameters as {
          properties: { range: { enum: string[] } };
        }
      ).properties;
      expect([...range.enum].sort()).toEqual([
        "all_time",
        "half_yearly",
        "month",
        "quarter",
        "this_month",
        "this_week",
        "this_year",
        "week",
        "year",
      ]);
    }
  });

  it.each([
    ["America/Los_Angeles", "2026-11-29"],
    ["Europe/London", "2026-11-30"],
  ])(
    "tells the model today's date in the Listener's time zone (%s)",
    async (timeZone, date) => {
      const requests = ollamaReplies([noToolCall]);

      await ask(context(), [QUESTION], timeZone);

      const system = requests[0].messages[0].content;
      expect(system).toContain(date);
      expect(system).toContain(timeZone);
    },
  );
});

describe("Asking with tool calls", () => {
  it("runs the requested tool on the Listener's ListenBrainz stats", async () => {
    ollamaReplies([oneToolCall1, oneToolCall2]);

    await ask(context(), [QUESTION], TIME_ZONE);

    expect(statsRequests).toEqual([
      {
        path: `/1/stats/user/${USERNAME}/artists`,
        range: "this_month",
        count: "25",
        authorization: `Token ${TOKEN}`,
      },
    ]);
  });

  it("sends the tool's rows back to the model and answers with its next reply", async () => {
    const requests = ollamaReplies([oneToolCall1, oneToolCall2]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests).toHaveLength(2);
    expect(requests[1].messages.slice(1)).toEqual([
      QUESTION,
      expect.objectContaining({
        role: "assistant",
        tool_calls: oneToolCall1.message.tool_calls,
      }),
      { role: "tool", tool_name: "top_artists", content: expect.any(String) },
    ]);
    const [toolMessage] = toolMessages(requests[1]);
    expect(JSON.parse(toolMessage.content)).toEqual(ARTIST_ROWS);
    expect(result.answer).toBe(oneToolCall2.message.content);
  });

  it("returns every tool call with its arguments and rows", async () => {
    ollamaReplies([oneToolCall1, oneToolCall2]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(result.toolCalls).toEqual([
      {
        name: "top_artists",
        arguments: { range: "this_month" },
        rows: ARTIST_ROWS,
      },
    ]);
  });

  it("accepts arguments sent as a JSON string", async () => {
    const stringArguments = structuredClone(oneToolCall1);
    stringArguments.message.tool_calls[0].function.arguments = JSON.stringify({
      range: "this_month",
    }) as never;
    ollamaReplies([stringArguments, oneToolCall2]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(statsRequests.map(r => r.range)).toEqual(["this_month"]);
    expect(result.toolCalls).toEqual([
      {
        name: "top_artists",
        arguments: { range: "this_month" },
        rows: ARTIST_ROWS,
      },
    ]);
    expect(result.answer).toBe(oneToolCall2.message.content);
  });

  it("keeps going while the model asks for tools, one round after another", async () => {
    const requests = ollamaReplies([
      twoToolCalls1,
      twoToolCalls2,
      twoToolCalls3,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests).toHaveLength(3);
    expect(toolMessages(requests[2])).toHaveLength(2);
    expect(statsRequests.map(r => r.range)).toEqual(["this_month", "all_time"]);
    expect(result.toolCalls.map(call => call.arguments)).toEqual([
      { range: "this_month" },
      { range: "all_time" },
    ]);
    expect(result.answer).toBe(twoToolCalls3.message.content);
  });

  it("adds up the tokens and time of every request to Ollama", async () => {
    ollamaReplies([twoToolCalls1, twoToolCalls2, twoToolCalls3]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    // prompt_eval_count 650 + 830 + 1010, eval_count 21 + 22 + 17, eval_duration 0.5s + 0.5s + 0.4s
    expect(result.usage).toEqual({
      requests: 3,
      promptTokens: 2490,
      outputTokens: 60,
      outputSeconds: 1.4,
    });
  });
});

describe("When Loom can't ask", () => {
  it("tells a Listener without ListenBrainz to link it, without calling Ollama", async () => {
    const requests = ollamaReplies([noToolCall]);

    const result = await ask(context("bob"), [QUESTION], TIME_ZONE);

    expect(result.answer).toBe(MESSAGES.listenbrainz_not_connected);
    expect(result.toolCalls).toEqual([]);
    expect(requests).toEqual([]);
  });

  it.each([
    ["isn't running", () => HttpResponse.error()],
    ["answers 503", () => new HttpResponse(null, { status: 503 })],
  ])("names Ollama when it %s", async (_, response) => {
    const requests = ollamaRespondsWith(response);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests).toHaveLength(1);
    expect(result.answer).toBe(MESSAGES.ollama_unavailable);
    expect(result.answer).toContain("Ollama");
  });

  it("fails loudly when the model isn't pulled, since that's a setup mistake", async () => {
    ollamaRespondsWith(() =>
      HttpResponse.json(
        { error: "model 'qwen3.6:35b-a3b' not found" },
        { status: 404 },
      ),
    );

    const error = await ask(context(), [QUESTION], TIME_ZONE).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(LoomError);
    expect((error as Error).message).toContain(
      "model 'qwen3.6:35b-a3b' not found",
    );
  });
});

describe("Privacy (ADR 0011)", () => {
  it("never sends anything from the Spotify Connection to the model", async () => {
    await insertSpotifyConnection("alice", {
      accessToken: "spotify-access-token",
      refreshToken: "spotify-refresh-token",
    });
    const requests = ollamaReplies([oneToolCall1, oneToolCall2]);

    await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests).toHaveLength(2);
    const sent = JSON.stringify(requests);
    expect(sent).not.toContain("spotify-alice");
    expect(sent).not.toContain("spotify-access-token");
    expect(sent).not.toContain("spotify-refresh-token");
    expect(sent).not.toContain(TOKEN);
  });
});
