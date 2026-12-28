import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { ask } from "@/core/ask";
import { connectListenBrainz } from "@/core/connections";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { COULDNT_ANSWER, MESSAGES } from "@/core/messages";
import { RANGES } from "@/core/range";
import { topLists, type TopRow } from "@/core/top-lists";
import { getDb } from "@/db/client";
import { plays } from "@/db/schema";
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
const QUESTION = {
  role: "user",
  content: "Who have I listened to most this month?",
} as const;

const BIG_THIEF = "9f81247f-7f57-42f3-a8ba-75bef554e591";
const NOT = "d7a83b9e-3623-4a2f-8a19-715a8ae374a5";
const TWO_HANDS = "7b95343d-835d-474c-bba0-0025462b36c5";
const ADRIANNE_LENKER = "4c3d5a7e-9b2f-4e61-8d0a-7f1e2c3b4a52";
const ANYTHING = "2a1b0c9d-8e7f-4a6b-9c5d-4e3f2a1b0c9d";
const SONGS = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";

type PlaySpec = {
  listenerId?: string;
  source?: "streaming_history" | "listenbrainz";
  at?: string;
  artist: string;
  track?: string;
  album?: string | null;
  artistMbids?: string[];
  recordingMbid?: string;
  releaseGroupMbid?: string;
};

let played = 0;

/** One Listen. Without `at`, Listens are a minute apart from Nov 10 */
async function listen({
  listenerId = "alice",
  source = "streaming_history",
  at,
  artist,
  track = `Track ${played}`,
  album = `Album ${played}`,
  artistMbids,
  recordingMbid,
  releaseGroupMbid,
}: PlaySpec) {
  const listenedAt = at
    ? new Date(at)
    : new Date(Date.UTC(2026, 10, 10) + played * 60_000);
  played += 1;
  await getDb(env)
    .insert(plays)
    .values({
      listenerId,
      kind: "listen",
      source,
      listenedAt,
      artistName: artist,
      trackName: track,
      albumName: album,
      artistMbids,
      artistNames: artistMbids && [artist],
      recordingMbid,
      releaseGroupMbid,
    });
}

async function listenTimes(times: number, spec: PlaySpec) {
  for (let i = 0; i < times; i += 1) await listen(spec);
}

const BIG_THIEF_NOT = {
  artist: "Big Thief",
  track: "Not",
  album: "Two Hands",
  artistMbids: [BIG_THIEF],
  recordingMbid: NOT,
  releaseGroupMbid: TWO_HANDS,
};

// Alice's Listens, all earlier this month, as the model should see them
const ARTIST_ROWS = [
  { name: "Big Thief", listens: 3, mbid: BIG_THIEF },
  { name: "Adrianne Lenker", listens: 2, mbid: ADRIANNE_LENKER },
  { name: "Wednesday", listens: 1, mbid: null },
];
const ALBUM_ROWS = [
  { name: "Two Hands", artist: "Big Thief", listens: 3, mbid: TWO_HANDS },
  { name: "Songs", artist: "Adrianne Lenker", listens: 2, mbid: SONGS },
  { name: "Rat Saw God", artist: "Wednesday", listens: 1, mbid: null },
];
const TRACK_ROWS = [
  { name: "Not", artist: "Big Thief", listens: 3, mbid: NOT },
  { name: "Anything", artist: "Adrianne Lenker", listens: 2, mbid: ANYTHING },
  { name: "Bull Believer", artist: "Wednesday", listens: 1, mbid: null },
];

function context(listenerId = "alice", overrides: Partial<Env> = {}) {
  return {
    db: getDb(env),
    env: { ...env, ...overrides },
    listenerId,
    now: NOW,
  } satisfies LoomContext;
}

const thinkingOn = () => context("alice", { OLLAMA_THINK: "true" });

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
  played = 0;
  await insertListener("alice", NOW);
  await insertListener("bob", NOW);
  network.use(
    http.get("https://api.listenbrainz.org/1/validate-token", () =>
      HttpResponse.json(validToken),
    ),
  );
  await connectListenBrainz(context("alice"), TOKEN);

  await listenTimes(2, BIG_THIEF_NOT);
  await listen({ ...BIG_THIEF_NOT, source: "listenbrainz" });
  await listenTimes(2, {
    artist: "Adrianne Lenker",
    track: "Anything",
    album: "Songs",
    artistMbids: [ADRIANNE_LENKER],
    recordingMbid: ANYTHING,
    releaseGroupMbid: SONGS,
  });
  await listen({
    artist: "Wednesday",
    track: "Bull Believer",
    album: "Rat Saw God",
  });
  // Bob listens more, but only to his own Top Lists
  await listenTimes(5, { listenerId: "bob", artist: "Mitski" });
});

describe("Asking without a tool call", () => {
  it("answers with the model's reply", async () => {
    ollamaReplies([noToolCall]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(result.answer).toBe(noToolCall.message.content);
    expect(result.toolCalls).toEqual([]);
  });

  it("sends the Chat to the configured model, with thinking off and a set context length", async () => {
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

  it("offers the top Artists, Albums and Tracks tools, each taking one of the Listening page's Ranges", async () => {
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
      expect(tool.function.description).not.toContain("ListenBrainz");
      expect(tool.function.parameters).toMatchObject({
        type: "object",
        required: ["range"],
      });
      const { range } = (
        tool.function.parameters as {
          properties: { range: { enum: string[]; description: string } };
        }
      ).properties;
      expect(range.enum).toEqual([
        "this_week",
        "last_7_days",
        "this_month",
        "last_30_days",
        "this_year",
        "last_365_days",
        "all_time",
      ]);
      // A small model needs each Range explained in words
      for (const name of RANGES) expect(range.description).toContain(name);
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

  it("tells the model which Markdown the page renders", async () => {
    const requests = ollamaReplies([noToolCall]);

    await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests[0].messages[0].content).toContain(
      "Format answers in Markdown: short paragraphs, lists, bold and tables. No headings, links or images.",
    );
  });

  it("tells the model counts, ranks and Listens come only from its tools", async () => {
    const requests = ollamaReplies([noToolCall]);

    await ask(context(), [QUESTION], TIME_ZONE);

    const system = requests[0].messages[0].content;
    expect(system).toContain(
      "Counts, ranks and Listens come only from what your tools return.",
    );
    expect(system).not.toContain("Answer only from what your tools return.");
  });

  it("tells the model to look up the Listener's listening rather than ask them", async () => {
    const requests = ollamaReplies([noToolCall]);

    await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests[0].messages[0].content).toContain(
      "Always look up the Listener's listening with a tool before answering. Never ask them what they listened to.",
    );
  });

  it("lets the model talk about music from what it knows, apart from the counts", async () => {
    const requests = ollamaReplies([noToolCall]);

    await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests[0].messages[0].content).toContain(
      'You may describe Artists, Albums and genres from what you know about music, e.g. "these lean toward indie rock". Keep that in its own sentences, e.g. "From what I know about these artists…", and never mix it into a count or a Top List.',
    );
  });

  it("tells the model never to recommend music, and to point the Listener to the Explore page", async () => {
    const requests = ollamaReplies([noToolCall]);

    await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests[0].messages[0].content).toContain(
      "Never recommend music, not even one Artist, Album or Track. If asked for recommendations, say suggestions from a Chat are coming, and point the Listener to the Explore page.",
    );
  });

  it("no longer tells the model about ListenBrainz's ranges or stats", async () => {
    const requests = ollamaReplies([noToolCall]);

    await ask(context(), [QUESTION], TIME_ZONE);

    expect(requests[0].messages[0].content).not.toContain("ListenBrainz");
  });
});

describe("Asking with tool calls", () => {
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
    expect(result.toolCalls.map(call => call.arguments)).toEqual([
      { range: "this_month" },
      { range: "all_time" },
    ]);
    expect(result.toolCalls.map(call => call.rows)).toEqual([
      ARTIST_ROWS,
      ARTIST_ROWS,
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

describe("Top Lists from Loom's own Listens", () => {
  it.each([
    ["top_artists", ARTIST_ROWS],
    ["top_albums", ALBUM_ROWS],
    ["top_tracks", TRACK_ROWS],
  ])(
    "%s returns the Listener's own rows, with Streaming History and ListenBrainz Listens counted together",
    async (tool, rows) => {
      ollamaReplies([
        askingFor({ name: tool, arguments: { range: "this_month" } }),
        oneToolCall2,
      ]);

      const result = await ask(context(), [QUESTION], TIME_ZONE);

      expect(result.toolCalls).toEqual([
        { name: tool, arguments: { range: "this_month" }, rows },
      ]);
    },
  );

  it.each([
    ["top_artists", "artists"],
    ["top_albums", "albums"],
    ["top_tracks", "tracks"],
  ] as const)(
    "%s answers the page's Top List for the Range, in the same order, just longer",
    async (tool, list) => {
      for (let i = 1; i <= 12; i += 1) {
        await listen({ artist: `Artist ${i}`, at: "2026-11-20T12:00:00Z" });
      }
      ollamaReplies([
        askingFor({ name: tool, arguments: { range: "last_30_days" } }),
        oneToolCall2,
      ]);

      const result = await ask(context(), [QUESTION], TIME_ZONE);
      const page = await topLists(context(), "last_30_days", TIME_ZONE);

      // The page's rows, without the key it uses to tell them apart
      const asToolRow = ({ key: _, artist, ...row }: TopRow) =>
        artist === null ? row : { ...row, artist };
      const { rows } = result.toolCalls[0];
      expect(rows.length).toBeGreaterThan(10);
      expect(rows.slice(0, 10)).toEqual(page[list].map(asToolRow));
    },
  );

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
    expect(result.toolCalls.map(call => call.rows)).toEqual([
      ARTIST_ROWS,
      TRACK_ROWS,
    ]);
  });

  it.each(["top_artists", "top_albums", "top_tracks"])(
    "%s returns at most 25 rows",
    async tool => {
      for (let i = 1; i <= 30; i += 1) {
        await listen({ artist: `Artist ${i}` });
      }
      const requests = ollamaReplies([
        askingFor({ name: tool, arguments: { range: "all_time" } }),
        oneToolCall2,
      ]);

      const result = await ask(context(), [QUESTION], TIME_ZONE);

      expect(result.toolCalls[0].rows).toHaveLength(25);
      const [toolMessage] = toolMessages(requests[1]);
      expect(JSON.parse(toolMessage.content)).toHaveLength(25);
    },
  );

  // 23:00 Sunday in London is 15:00 Sunday in Los Angeles. London's week started at Monday midnight, 5 hours ago
  it.each([
    ["America/Los_Angeles", ["Late Night"]],
    ["Europe/London", []],
  ])(
    "counts this_week in the Listener's time zone (%s)",
    async (timeZone, names) => {
      await listen({ artist: "Late Night", at: "2026-11-29T23:00:00Z" });
      ollamaReplies([
        askingFor({ name: "top_artists", arguments: { range: "this_week" } }),
        oneToolCall2,
      ]);

      const result = await ask(context(), [QUESTION], timeZone);

      expect(result.toolCalls[0].rows.map(row => row.name)).toEqual(names);
    },
  );
});

describe("When a Range has no Listens", () => {
  it.each(["top_artists", "top_albums", "top_tracks"])(
    "%s tells the model there are none, with no rows, and carries on",
    async tool => {
      const requests = ollamaReplies([
        askingFor({ name: tool, arguments: { range: "this_week" } }),
        oneToolCall2,
      ]);

      const result = await ask(context(), [QUESTION], TIME_ZONE);

      expect(toolMessages(requests[1])).toEqual([
        {
          role: "tool",
          tool_name: tool,
          content: "No Listens this week so far.",
        },
      ]);
      expect(result.toolCalls).toEqual([
        {
          name: tool,
          arguments: { range: "this_week" },
          rows: [],
          empty: "no_listens",
        },
      ]);
      expect(result.answer).toBe(oneToolCall2.message.content);
    },
  );

  it("tells the model when the Range has Listens but none with an album name, as the page does", async () => {
    await listen({
      artist: "Pale Harbor",
      album: null,
      at: "2026-11-25T12:00:00Z",
    });
    await listen({
      artist: "Pale Harbor",
      album: " ",
      at: "2026-11-26T12:00:00Z",
    });
    const requests = ollamaReplies([
      askingFor({ name: "top_albums", arguments: { range: "this_week" } }),
      oneToolCall2,
    ]);

    const result = await ask(context(), [QUESTION], TIME_ZONE);

    expect(toolMessages(requests[1])).toEqual([
      {
        role: "tool",
        tool_name: "top_albums",
        content: "None of these Listens have an album name.",
      },
    ]);
    expect(result.toolCalls).toEqual([
      {
        name: "top_albums",
        arguments: { range: "this_week" },
        rows: [],
        empty: "no_album_names",
      },
    ]);
  });
});

describe("When the model asks for something Loom can't run", () => {
  const unknownTool = {
    name: "top_genres",
    arguments: { range: "this_month" },
  };
  const invalidArguments = [
    ["a ListenBrainz range the page doesn't offer", { range: "quarter" }],
    ["a range Loom doesn't have", { range: "last_decade" }],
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

  it("lists the seven Ranges when the model sends one Loom doesn't have", async () => {
    const requests = ollamaReplies([
      askingFor({ name: "top_artists", arguments: { range: "quarter" } }),
      oneToolCall2,
    ]);

    await ask(context(), [QUESTION], TIME_ZONE);

    const [toolMessage] = toolMessages(requests[1]);
    expect(toolMessage.content).toContain(
      "this_week, last_7_days, this_month, last_30_days, this_year, last_365_days, all_time",
    );
  });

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

  it("counts failures across the whole Chat, not per kind", async () => {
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
