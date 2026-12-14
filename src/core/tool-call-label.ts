import { type } from "arktype";
import { rangeArguments, type ToolCall } from "@/core/ask-tools";
import type { StatsRange } from "@/listenbrainz/stats";

const LOOKUPS: Record<string, string> = {
  top_artists: "Top Artists",
  top_albums: "Top Albums",
  top_tracks: "Top Tracks",
};

// ListenBrainz's this_ ranges are the period so far, the others the last complete one
const RANGES: Record<StatsRange, string> = {
  this_week: "this week",
  this_month: "this month",
  this_year: "this year",
  week: "last week",
  month: "last month",
  quarter: "last quarter",
  year: "last year",
  half_yearly: "last 6 months",
  all_time: "all time",
};

/** A tool call in plain words, e.g. "Top Artists, last month (ListenBrainz)" */
export function toolCallLabel(call: ToolCall): string {
  const args = rangeArguments(call.arguments);
  const lookup = Object.hasOwn(LOOKUPS, call.name)
    ? LOOKUPS[call.name]
    : undefined;
  if (
    call.problem === "unknown_tool" ||
    call.problem === "invalid_arguments" ||
    args instanceof type.errors ||
    !lookup
  ) {
    return `${call.name}: call failed`;
  }

  const label = `${lookup}, ${RANGES[args.range]} (ListenBrainz)`;
  return call.problem === "no_stats_yet" ? `${label}: no stats yet` : label;
}
