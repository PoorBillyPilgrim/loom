import { type } from "arktype";
import type { LoomContext } from "@/core/context";
import { Range, RANGES } from "@/core/range";
import type { TimeZone } from "@/core/time-zone";
import { topList, type TopLists, type TopRow } from "@/core/top-lists";
import type { OllamaTool, OllamaToolCall } from "@/ollama/client";
import { NO_ALBUM_NAMES_MESSAGE, noListensMessage } from "@/ui/range";

// artist is only on Albums and Tracks
export type ToolRow = {
  name: string;
  artist?: string;
  listens: number;
  mbid: string | null;
};

export type ToolCall = {
  name: string;
  // As the model sent them, parsed when they arrive as a JSON string
  arguments: unknown;
  rows: ToolRow[];
  problem?: "unknown_tool" | "invalid_arguments";
  // Why a valid call has no rows. Albums can be empty when the Range has Listens
  empty?: "no_listens" | "no_album_names";
};

// More than the page's 10, so the model can answer "who's next?"
const MAX_ROWS = 25;

export const rangeArguments = type({ range: Range });

// Written by hand, since small models follow a plain enum better than ArkType's anyOf of consts
const RANGE_PARAMETERS = {
  type: "object",
  properties: {
    range: {
      type: "string",
      enum: [...RANGES],
      description:
        "One of the Listening page's Ranges, in the Listener's time zone. this_week is the week so far, from Monday. this_month is the month so far. this_year is the year so far. last_7_days, last_30_days and last_365_days are that many days ending today. all_time is every Listen.",
    },
  },
  required: ["range"],
};

type Tool = {
  definition: OllamaTool;
  // What the tool looks up, in the Listener's words, e.g. "Top Artists"
  lookup: string;
  list: keyof TopLists;
};

function tool(
  name: string,
  lookup: string,
  list: keyof TopLists,
  description: string,
): Tool {
  return {
    definition: {
      type: "function",
      function: { name, description, parameters: RANGE_PARAMETERS },
    },
    lookup,
    list,
  };
}

export const TOOLS: Record<string, Tool> = {
  top_artists: tool(
    "top_artists",
    "Top Artists",
    "artists",
    "The Listener's most listened-to Artists in a Range. Up to 25, each with its Listen count and MusicBrainz ID.",
  ),
  top_albums: tool(
    "top_albums",
    "Top Albums",
    "albums",
    "The Listener's most listened-to Albums in a Range. Up to 25, each with its artist, Listen count and MusicBrainz release group ID.",
  ),
  top_tracks: tool(
    "top_tracks",
    "Top Tracks",
    "tracks",
    "The Listener's most listened-to Tracks in a Range. Up to 25, each with its artist, Listen count and MusicBrainz recording ID.",
  ),
};

export const TOOL_DEFINITIONS = Object.values(TOOLS).map(t => t.definition);

// A Top List row without the page's key. Artists have no artist
function toolRow({ name, artist, listens, mbid }: TopRow): ToolRow {
  return artist === null
    ? { name, listens, mbid }
    : { name, artist, listens, mbid };
}

/** Runs one tool the model asked for, and what to send back to it */
export async function runToolCall(
  ctx: LoomContext,
  timeZone: TimeZone,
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
      content: `Invalid arguments for ${name}: ${valid.summary}. Send {"range": "<range>"}, with one of: ${RANGES.join(", ")}.`,
    };
  }

  const rows = (
    await topList(ctx, tool.list, valid.range, timeZone, MAX_ROWS)
  ).map(toolRow);
  if (rows.length > 0) {
    return {
      toolCall: { name, arguments: args, rows },
      content: JSON.stringify(rows),
    };
  }

  // As on the Listening page, only Albums can be empty when the Range has Listens
  const noAlbumNames =
    tool.list === "albums" &&
    (await topList(ctx, "artists", valid.range, timeZone, 1)).length > 0;
  return {
    toolCall: {
      name,
      arguments: args,
      rows,
      empty: noAlbumNames ? "no_album_names" : "no_listens",
    },
    content: noAlbumNames
      ? NO_ALBUM_NAMES_MESSAGE
      : noListensMessage(valid.range),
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
