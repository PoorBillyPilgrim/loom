import { type } from "arktype";
import { rangeArguments, TOOLS, type ToolCall } from "@/core/ask-tools";
import type { StatsRange } from "@/listenbrainz/stats";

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
  const tool = Object.hasOwn(TOOLS, call.name) ? TOOLS[call.name] : undefined;
  if (
    call.problem === "unknown_tool" ||
    call.problem === "invalid_arguments" ||
    args instanceof type.errors ||
    !tool
  ) {
    return `${call.name}: call failed`;
  }

  const label = `${tool.lookup}, ${RANGES[args.range]} (ListenBrainz)`;
  return call.problem === "no_stats_yet" ? `${label}: no stats yet` : label;
}
