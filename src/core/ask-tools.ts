import { type } from "arktype";
import {
  type AlbumRow,
  type ArtistRow,
  STATS_RANGES,
  topAlbums,
  topArtists,
  topTracks,
} from "@/listenbrainz/stats";
import type { OllamaTool, OllamaToolCall } from "@/ollama/client";

// Track rows have the same shape as Album rows
export type StatRow = ArtistRow | AlbumRow;

export type ToolCall = {
  name: string;
  // As the model sent them, parsed when they arrive as a JSON string
  arguments: unknown;
  rows: StatRow[];
  problem?: "no_stats_yet" | "unknown_tool" | "invalid_arguments";
};

type Credentials = { username: string; token: string };

export const rangeArguments = type({ range: type.enumerated(...STATS_RANGES) });

// Written by hand, since small models follow a plain enum better than ArkType's anyOf of consts
const RANGE_PARAMETERS = {
  type: "object",
  properties: {
    range: {
      type: "string",
      enum: [...STATS_RANGES],
      description:
        "A ListenBrainz range. this_week, this_month and this_year are the period so far. week, month, quarter, year and half_yearly are the last complete one. all_time is everything.",
    },
  },
  required: ["range"],
};

type Tool = {
  definition: OllamaTool;
  // What the tool looks up, in the Listener's words, e.g. "Top Artists"
  lookup: string;
  run: (
    credentials: Credentials,
    args: typeof rangeArguments.infer,
  ) => Promise<StatRow[] | null>;
};

function tool(
  name: string,
  lookup: string,
  description: string,
  run: Tool["run"],
): Tool {
  return {
    definition: {
      type: "function",
      function: { name, description, parameters: RANGE_PARAMETERS },
    },
    lookup,
    run,
  };
}

export const TOOLS: Record<string, Tool> = {
  top_artists: tool(
    "top_artists",
    "Top Artists",
    "The Listener's most listened-to Artists in a range, from ListenBrainz. Up to 25, each with its MusicBrainz ID and Listen count.",
    ({ username, token }, { range }) => topArtists(username, token, range),
  ),
  top_albums: tool(
    "top_albums",
    "Top Albums",
    "The Listener's most listened-to Albums in a range, from ListenBrainz. Up to 25, each with its MusicBrainz release group ID and Listen count.",
    ({ username, token }, { range }) => topAlbums(username, token, range),
  ),
  top_tracks: tool(
    "top_tracks",
    "Top Tracks",
    "The Listener's most listened-to Tracks in a range, from ListenBrainz. Up to 25, each with its MusicBrainz recording ID and Listen count.",
    ({ username, token }, { range }) => topTracks(username, token, range),
  ),
};

export const TOOL_DEFINITIONS = Object.values(TOOLS).map(t => t.definition);

/** Runs one tool the model asked for, and what to send back to it */
export async function runToolCall(
  credentials: Credentials,
  call: OllamaToolCall,
): Promise<{ toolCall: ToolCall; content: string }> {
  const { name } = call.function;
  const args = parseJson(call.function.arguments);

  const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
  if (!tool) {
    return {
      toolCall: { name, arguments: args, rows: [], problem: "unknown_tool" },
      content: `There's no tool called ${name}. Use one of: ${Object.keys(TOOLS).join(", ")}.`,
    };
  }

  const valid = rangeArguments(args);
  if (valid instanceof type.errors) {
    return {
      toolCall: {
        name,
        arguments: args,
        rows: [],
        problem: "invalid_arguments",
      },
      content: `Invalid arguments for ${name}: ${valid.summary}. Send {"range": "<range>"}, with one of: ${STATS_RANGES.join(", ")}.`,
    };
  }

  const rows = await tool.run(credentials, valid);
  if (!rows) {
    return {
      toolCall: { name, arguments: args, rows: [], problem: "no_stats_yet" },
      content:
        "ListenBrainz hasn't computed stats for this range yet. Recent or imported Listens can take a while to show up in stats.",
    };
  }
  return {
    toolCall: { name, arguments: args, rows },
    content: JSON.stringify(rows),
  };
}

// Ollama documents arguments as an object, but some models send a JSON string
function parseJson(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}
