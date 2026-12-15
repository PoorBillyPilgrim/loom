import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { ask } from "@/core/ask";
import { connectListenBrainz } from "@/core/connections";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { COULDNT_ANSWER, MESSAGES } from "@/core/messages";
import { getDb } from "@/db/client";
import browserCheck from "../fixtures/listenbrainz/browser-check.html?raw";
import artistStats from "../fixtures/listenbrainz/stats/artists.json";
import recordingStats from "../fixtures/listenbrainz/stats/recordings.json";
import releaseGroupStats from "../fixtures/listenbrainz/stats/release-groups.json";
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
  ollamaStreams,
  streamed,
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

const thinkingOn = () => context("alice", { OLLAMA_THINK: "true" });

const STATS = {
  artists: artistStats,
  "release-groups": releaseGroupStats,
  recordings: recordingStats,
};

/** ListenBrainz answers the nth stats request with responses[n], or else with the recorded stats */
function listenBrainzServesStats(responses: (() => Response)[] = []) {
  network.use(
    http.get(
      "https://api.listenbrainz.org/1/stats/user/:username/:stat",
      ({ request, params }) => {
        const url = new URL(request.url);
        statsRequests.push({
          path: url.pathname,
          range: url.searchParams.get("range"),
          count: url.searchParams.get("count"),
          authorization: request.headers.get("Authorization"),
        });
        const respond = responses[statsRequests.length - 1];
        return respond
          ? respond()
          : HttpResponse.json(STATS[params.stat as keyof typeof STATS]);
      },
    ),
  );
}

/** An edited copy of a recorded tool-call reply, asking for other calls */
function askingFor(...calls: { name: string; arguments: unknown }[]) {
  const reply = structuredClone(oneToolCall1);
  reply.message.tool_calls = calls.map((call, index) => ({
    id: `call_${index}`,
    function: { index, name: call.name, arguments: call.arguments },
  })) as typeof reply.message.tool_calls;
  return reply;
}

/** A copy of a recorded reply, with the model's reasoning added */
function withThinking<T extends { message: object }>(
  reply: T,
  thinking: string,
) {
  const copy = structuredClone(reply);
  return { ...copy, message: { ...copy.message, thinking } };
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
  listenBrainzServesStats();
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

  it("escapes the ListenBrainz username in the stats path", async () => {
    network.use(
      http.get("https://api.listenbrainz.org/1/validate-token", () =>
        HttpResponse.json({ ...validToken, user_name: "loom/listener" }),
      ),
    );
    await connectListenBrainz(context("bob"), TOKEN);
    ollamaReplies([oneToolCall1, oneToolCall2]);

    await ask(context("bob"), [QUESTION], TIME_ZONE);

    expect(statsRequests.map(request => request.path)).toEqual([
      "/1/stats/user/loom%2Flistener/artists",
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
    const replies = [twoToolCalls1, twoToolCalls2, twoToolCalls3];
    ollamaReplies(replies);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    // Totals come from the fixtures, so they still hold after re-recording
    const sum = (count: (reply: (typeof replies)[number]) => number) =>
      replies.reduce((total, reply) => total + count(reply), 0);
    expect(result.usage).toEqual({
      requests: 3,
      promptTokens: sum(reply => reply.prompt_eval_count),
      outputTokens: sum(reply => reply.eval_count),
      outputSeconds: sum(reply => reply.eval_duration / 1e9),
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

describe("Top Albums and Tracks", () => {
  it("returns the Listener's top Albums as ListenBrainz release groups", async () => {
    ollamaReplies([
      askingFor({ name: "top_albums", arguments: { range: "year" } }),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(statsRequests).toEqual([
      {
        path: `/1/stats/user/${USERNAME}/release-groups`,
        range: "year",
        count: "25",
        authorization: `Token ${TOKEN}`,
      },
    ]);
    expect(result.toolCalls).toEqual([
      {
        name: "top_albums",
        arguments: { range: "year" },
        rows: [
          {
            name: "Dragon New Warm Mountain I Believe in You",
            artistName: "Big Thief",
            mbid: "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9",
            listenCount: 44,
          },
          {
            name: "Bright Future",
            artistName: "Adrianne Lenker",
            mbid: null,
            listenCount: 27,
          },
        ],
      },
    ]);
  });

  it("returns the Listener's top Tracks as ListenBrainz recordings", async () => {
    ollamaReplies([
      askingFor({ name: "top_tracks", arguments: { range: "year" } }),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(statsRequests).toEqual([
      {
        path: `/1/stats/user/${USERNAME}/recordings`,
        range: "year",
        count: "25",
        authorization: `Token ${TOKEN}`,
      },
    ]);
    expect(result.toolCalls).toEqual([
      {
        name: "top_tracks",
        arguments: { range: "year" },
        rows: [
          {
            name: "Change",
            artistName: "Big Thief",
            mbid: "9c8b7a6d-5e4f-4321-8a9b-0c1d2e3f4a5b",
            listenCount: 12,
          },
          {
            name: "Bull Believer",
            artistName: "Wednesday",
            mbid: null,
            listenCount: 9,
          },
        ],
      },
    ]);
  });

  it("runs every tool the model asks for in one reply, in order, as one round", async () => {
    const requests = ollamaReplies([
      askingFor(
        { name: "top_artists", arguments: { range: "this_month" } },
        { name: "top_tracks", arguments: { range: "this_month" } },
      ),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests).toHaveLength(2);
    expect(toolMessages(requests[1]).map(message => message.tool_name)).toEqual(
      ["top_artists", "top_tracks"],
    );
    expect(result.toolCalls.map(call => call.name)).toEqual([
      "top_artists",
      "top_tracks",
    ]);
    expect(result.toolCalls[1].rows).toHaveLength(2);
  });

  it.each([
    ["top_artists", "artists", "artist_name"],
    ["top_albums", "release_groups", "release_group_name"],
    ["top_tracks", "recordings", "track_name"],
  ] as const)("%s returns at most 25 rows", async (tool, list, nameField) => {
    listenBrainzServesStats([
      () =>
        HttpResponse.json({
          payload: {
            [list]: Array.from({ length: 30 }, (_, index) => ({
              // For artists, the row's own name replaces this one
              artist_name: "Big Thief",
              [nameField]: `Row ${index + 1}`,
              listen_count: 30 - index,
            })),
          },
        }),
    ]);
    const requests = ollamaReplies([
      askingFor({ name: tool, arguments: { range: "all_time" } }),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(result.toolCalls[0].rows).toHaveLength(25);
    expect(result.toolCalls[0].rows[24]).toMatchObject({
      name: "Row 25",
      listenCount: 6,
    });
    const [toolMessage] = toolMessages(requests[1]);
    expect(JSON.parse(toolMessage.content)).toHaveLength(25);
  });
});

describe("When ListenBrainz hasn't computed stats yet", () => {
  it("tells the model ListenBrainz hasn't computed them, and why, and carries on", async () => {
    listenBrainzServesStats([() => new HttpResponse(null, { status: 204 })]);
    const requests = ollamaReplies([oneToolCall1, oneToolCall2]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(toolMessages(requests[1])).toEqual([
      {
        role: "tool",
        tool_name: "top_artists",
        content:
          "ListenBrainz hasn't computed stats for this range yet. Recent or imported Listens can take a while to show up in stats.",
      },
    ]);
    expect(result.toolCalls).toEqual([
      {
        name: "top_artists",
        arguments: { range: "this_month" },
        rows: [],
        problem: "no_stats_yet",
      },
    ]);
    expect(result.answer).toBe(oneToolCall2.message.content);
  });
});

describe("When ListenBrainz fails during a Conversation", () => {
  it.each([
    [
      "is rate limited",
      () => new HttpResponse(null, { status: 429 }),
      MESSAGES.listenbrainz_rate_limited,
    ],
    [
      "answers 503",
      () => new HttpResponse(null, { status: 503 }),
      MESSAGES.listenbrainz_unavailable,
    ],
    [
      "can't be reached",
      () => HttpResponse.error(),
      MESSAGES.listenbrainz_unavailable,
    ],
    [
      "answers with a browser check instead of JSON",
      () => HttpResponse.html(browserCheck),
      MESSAGES.listenbrainz_unavailable,
    ],
  ])(
    "stops with a plain message when ListenBrainz %s, keeping earlier tool calls",
    async (_, failure, message) => {
      listenBrainzServesStats([() => HttpResponse.json(artistStats), failure]);
      const requests = ollamaReplies([
        twoToolCalls1,
        twoToolCalls2,
        twoToolCalls3,
      ]);

      const result = await ask(context(), [QUESTION], TIME_ZONE);

      expect(result.answer).toBe(message);
      expect(result.toolCalls).toEqual([
        {
          name: "top_artists",
          arguments: { range: "this_month" },
          rows: ARTIST_ROWS,
        },
      ]);
      expect(requests).toHaveLength(2);
    },
  );

  it("tells the Listener to link ListenBrainz again when it can't find their account, keeping earlier tool calls", async () => {
    listenBrainzServesStats([
      () => HttpResponse.json(artistStats),
      () =>
        HttpResponse.json(
          { code: 404, error: `Cannot find user: ${USERNAME}` },
          { status: 404 },
        ),
    ]);
    const requests = ollamaReplies([
      twoToolCalls1,
      twoToolCalls2,
      twoToolCalls3,
    ]);

    await expect(ask(context(), [QUESTION], TIME_ZONE)).resolves.toMatchObject({
      answer: MESSAGES.listenbrainz_account_not_found,
      toolCalls: [
        {
          name: "top_artists",
          arguments: { range: "this_month" },
          rows: ARTIST_ROWS,
        },
      ],
    });
    expect(requests).toHaveLength(2);
  });
});

describe("When the model asks for something Loom can't run", () => {
  const unknownTool = {
    name: "top_genres",
    arguments: { range: "this_month" },
  };
  const invalidArguments = [
    ["a range ListenBrainz doesn't have", { range: "last_decade" }],
    ["no range", {}],
    ["arguments that aren't JSON", '{"range": "this_mon'],
  ] as const;

  it("tells the model about an unknown tool and lets it try again", async () => {
    const requests = ollamaReplies([askingFor(unknownTool), oneToolCall2]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    const [toolMessage] = toolMessages(requests[1]);
    expect(toolMessage).toMatchObject({
      role: "tool",
      tool_name: "top_genres",
    });
    expect(toolMessage.content).toContain("top_genres");
    expect(statsRequests).toEqual([]);
    expect(result.toolCalls).toEqual([
      {
        name: "top_genres",
        arguments: { range: "this_month" },
        rows: [],
        problem: "unknown_tool",
      },
    ]);
    expect(result.answer).toBe(oneToolCall2.message.content);
  });

  it("treats a tool named like a built-in property as unknown", async () => {
    ollamaReplies([
      askingFor({ name: "toString", arguments: { range: "this_month" } }),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(result.toolCalls).toEqual([
      {
        name: "toString",
        arguments: { range: "this_month" },
        rows: [],
        problem: "unknown_tool",
      },
    ]);
    expect(result.answer).toBe(oneToolCall2.message.content);
  });

  it.each(invalidArguments)(
    "tells the model about %s and lets it try again",
    async (_, args) => {
      const requests = ollamaReplies([
        askingFor({ name: "top_artists", arguments: args }),
        oneToolCall2,
      ]);

      const result = await ask(context(), [QUESTION], TIME_ZONE);

      const [toolMessage] = toolMessages(requests[1]);
      expect(toolMessage).toMatchObject({
        role: "tool",
        tool_name: "top_artists",
      });
      expect(toolMessage.content).toContain("range");
      expect(statsRequests).toEqual([]);
      expect(result.toolCalls).toEqual([
        {
          name: "top_artists",
          arguments: args,
          rows: [],
          problem: "invalid_arguments",
        },
      ]);
      expect(result.answer).toBe(oneToolCall2.message.content);
    },
  );

  it("gives up after a second unknown tool", async () => {
    const requests = ollamaReplies([
      askingFor(unknownTool),
      askingFor(unknownTool),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(result.answer).toBe(COULDNT_ANSWER);
    expect(requests).toHaveLength(2);
    expect(result.toolCalls.map(call => call.problem)).toEqual([
      "unknown_tool",
      "unknown_tool",
    ]);
  });

  it.each(invalidArguments)("gives up after %s twice", async (_, args) => {
    const invalid = { name: "top_artists", arguments: args };
    const requests = ollamaReplies([
      askingFor(invalid),
      askingFor(invalid),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(result.answer).toBe(COULDNT_ANSWER);
    expect(requests).toHaveLength(2);
  });

  it("counts failures across the whole Conversation, not per kind", async () => {
    const requests = ollamaReplies([
      askingFor(unknownTool),
      askingFor({ name: "top_artists", arguments: { range: "last_decade" } }),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(result.answer).toBe(COULDNT_ANSWER);
    expect(requests).toHaveLength(2);
  });

  it("gives up after 5 rounds of tool calls", async () => {
    const requests = ollamaReplies([
      ...Array.from({ length: 6 }, () => oneToolCall1),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(result.answer).toBe(COULDNT_ANSWER);
    expect(requests).toHaveLength(6);
    expect(result.toolCalls).toHaveLength(5);
    expect(statsRequests).toHaveLength(5);
  });
});

describe("Thinking", () => {
  it("is off by default, so there's no reasoning", async () => {
    const requests = ollamaReplies([oneToolCall1, oneToolCall2]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests.map(request => request.think)).toEqual([false, false]);
    expect(result.thinking).toEqual([]);
  });

  it("asks for thinking on every request when the run turns it on", async () => {
    const requests = ollamaReplies([oneToolCall1, oneToolCall2]);

    await ask(thinkingOn(), [QUESTION], TIME_ZONE);

    expect(requests.map(request => request.think)).toEqual([true, true]);
  });

  it("keeps each reply's reasoning in order, skipping replies without any", async () => {
    ollamaReplies([
      withThinking(twoToolCalls1, "Start with this month's top Artists."),
      twoToolCalls2,
      withThinking(twoToolCalls3, "Compare the two ranges."),
    ]);

    const result = await ask(thinkingOn(), [QUESTION], TIME_ZONE);

    expect(result.thinking).toEqual([
      "Start with this month's top Artists.",
      "Compare the two ranges.",
    ]);
  });

  it("skips empty reasoning", async () => {
    ollamaReplies([
      withThinking(oneToolCall1, ""),
      withThinking(oneToolCall2, "Big Thief is well ahead."),
    ]);

    const result = await ask(thinkingOn(), [QUESTION], TIME_ZONE);

    expect(result.thinking).toEqual(["Big Thief is well ahead."]);
  });

  it("sends the model its earlier reasoning with its tool-call reply", async () => {
    const requests = ollamaReplies([
      withThinking(oneToolCall1, "Look up this month's top Artists."),
      oneToolCall2,
    ]);

    await ask(thinkingOn(), [QUESTION], TIME_ZONE);

    const assistant = requests[1].messages.find(
      message => message.role === "assistant",
    );
    expect(assistant?.thinking).toBe("Look up this month's top Artists.");
  });
});

describe("Watching the model think", () => {
  const replies = () => [
    withThinking(twoToolCalls1, "Start with this month's top Artists."),
    twoToolCalls2,
    withThinking(twoToolCalls3, "Compare the two ranges."),
  ];

  /** Keeps each piece of reasoning with the request it came from */
  function watcher() {
    const pieces: { request: number; text: string }[] = [];
    return {
      pieces,
      onThinking: (text: string, request: number) => {
        pieces.push({ request, text });
      },
    };
  }

  it("streams every request while something is watching", async () => {
    const requests = ollamaStreams(replies());

    await ask(thinkingOn(), [QUESTION], TIME_ZONE, watcher());

    expect(requests.map(request => request.stream)).toEqual([true, true, true]);
  });

  it("passes on the reasoning a piece at a time, with the request it came from", async () => {
    ollamaStreams(replies());
    const { pieces, onThinking } = watcher();

    await ask(thinkingOn(), [QUESTION], TIME_ZONE, { onThinking });

    const textOf = (request: number) =>
      pieces
        .filter(piece => piece.request === request)
        .map(piece => piece.text);
    expect(textOf(1).length).toBeGreaterThan(1);
    expect(textOf(1).join("")).toBe("Start with this month's top Artists.");
    expect(textOf(2)).toEqual([]);
    expect(textOf(3).join("")).toBe("Compare the two ranges.");
    expect(pieces.map(piece => piece.request)).toEqual(
      pieces.map(piece => piece.request).sort((a, b) => a - b),
    );
  });

  it("gives the same result as without streaming", async () => {
    ollamaReplies(replies());
    const whole = await ask(thinkingOn(), [QUESTION], TIME_ZONE);

    const requests = ollamaStreams(replies());
    const live = await ask(thinkingOn(), [QUESTION], TIME_ZONE, watcher());

    expect(requests.every(request => request.stream === true)).toBe(true);
    expect(live).toEqual(whole);
    expect(live.toolCalls).toHaveLength(2);
    expect(live.thinking).toHaveLength(2);
  });

  it("can't reach Ollama when the stream ends early, and keeps earlier tool calls", async () => {
    ollamaStreams([oneToolCall1, streamed(oneToolCall2).slice(0, -1)]);

    const result = ask(thinkingOn(), [QUESTION], TIME_ZONE, watcher());

    await expect(result).resolves.toMatchObject({
      answer: MESSAGES.ollama_unavailable,
      toolCalls: [{ name: "top_artists" }],
    });
  });

  it("can't reach Ollama when the connection drops mid-stream, and keeps earlier tool calls", async () => {
    ollamaStreams([
      oneToolCall1,
      { lines: streamed(oneToolCall2).slice(0, 3), end: "dropped" },
    ]);

    const result = ask(thinkingOn(), [QUESTION], TIME_ZONE, watcher());

    await expect(result).resolves.toMatchObject({
      answer: MESSAGES.ollama_unavailable,
      toolCalls: [{ name: "top_artists" }],
    });
  });

  it("reads the last line even without a final newline", async () => {
    ollamaStreams([{ lines: streamed(noToolCall), end: "no final newline" }]);

    const result = await ask(thinkingOn(), [QUESTION], TIME_ZONE, watcher());

    expect(result.answer).toBe(noToolCall.message.content);
    expect(result.usage.requests).toBe(1);
  });

  it("throws Ollama's error when one arrives mid-stream", async () => {
    ollamaStreams([
      oneToolCall1,
      [
        ...streamed(oneToolCall2).slice(0, 2),
        JSON.stringify({ error: "model runner has unexpectedly stopped" }),
      ],
    ]);

    const error = await ask(
      thinkingOn(),
      [QUESTION],
      TIME_ZONE,
      watcher(),
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(LoomError);
    expect((error as Error).message).toContain(
      "model runner has unexpectedly stopped",
    );
  });

  it("can't reach Ollama when it fails before streaming starts", async () => {
    const requests = ollamaRespondsWith(
      () => new HttpResponse(null, { status: 503 }),
    );

    const result = await ask(thinkingOn(), [QUESTION], TIME_ZONE, watcher());

    expect(requests[0].stream).toBe(true);
    expect(result.answer).toBe(MESSAGES.ollama_unavailable);
  });
});
