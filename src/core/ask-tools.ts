import { type } from "arktype";
import { STATS_RANGES, topArtists, type ArtistRow } from "@/listenbrainz/stats";
import type { OllamaTool } from "@/ollama/client";

export type StatRow = ArtistRow;

type Credentials = { username: string; token: string };

const rangeArguments = type({ range: type.enumerated(...STATS_RANGES) });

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
  run: (
    credentials: Credentials,
    args: typeof rangeArguments.infer,
  ) => Promise<StatRow[] | null>;
};

function tool(name: string, description: string, run: Tool["run"]): Tool {
  return {
    definition: {
      type: "function",
      function: { name, description, parameters: RANGE_PARAMETERS },
    },
    run,
  };
}

const notYet = () => Promise.resolve([]);

export const TOOLS: Record<string, Tool> = {
  top_artists: tool(
    "top_artists",
    "The Listener's most listened-to Artists in a range, from ListenBrainz. Up to 25, each with its MusicBrainz ID and Listen count.",
    ({ username, token }, { range }) => topArtists(username, token, range),
  ),
  top_albums: tool(
    "top_albums",
    "The Listener's most listened-to Albums in a range, from ListenBrainz. Up to 25, each with its MusicBrainz release group ID and Listen count.",
    notYet,
  ),
  top_tracks: tool(
    "top_tracks",
    "The Listener's most listened-to Tracks in a range, from ListenBrainz. Up to 25, each with its MusicBrainz recording ID and Listen count.",
    notYet,
  ),
};

export const TOOL_DEFINITIONS = Object.values(TOOLS).map(t => t.definition);

export function parseArguments(raw: unknown) {
  // Ollama documents arguments as an object, but some models send a JSON string
  const parsed: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
  return rangeArguments.assert(parsed);
}
