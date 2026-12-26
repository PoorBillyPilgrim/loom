import { type } from "arktype";
import { Range } from "@/core/range";

export type Period = "week" | "month" | "year" | "all_time";
export type Side = "this" | "last";

const RANGES: Record<Exclude<Period, "all_time">, Record<Side, Range>> = {
  week: { this: "this_week", last: "last_7_days" },
  month: { this: "this_month", last: "last_30_days" },
  year: { this: "this_year", last: "last_365_days" },
};

export function periodOf(range: Range): Period {
  for (const [period, sides] of Object.entries(RANGES)) {
    if (sides.this === range || sides.last === range) return period as Period;
  }
  return "all_time";
}

// All time greys out the second control on Last
export function sideOf(range: Range): Side {
  return range.startsWith("this_") ? "this" : "last";
}

export function rangeOf(period: Period, side: Side): Range {
  return period === "all_time" ? "all_time" : RANGES[period][side];
}

// An old bookmark or hand-edited URL shouldn't break the page
const RangeOrDefault = type("unknown").pipe((value): Range =>
  Range.allows(value) ? value : "last_30_days",
);

export const ListeningSearch = type({
  range: RangeOrDefault.default("last_30_days"),
});

const PHRASES: Record<Range, string> = {
  this_week: "this week so far",
  last_7_days: "last 7 days",
  this_month: "this month so far",
  last_30_days: "last 30 days",
  this_year: "this year so far",
  last_365_days: "last 365 days",
  all_time: "all time",
};

/** e.g. "this week so far", for "Top Artists · this week so far" */
export function rangePhrase(range: Range): string {
  return PHRASES[range];
}

export function noListensMessage(range: Range): string {
  if (range === "all_time") return "No Listens yet.";
  return sideOf(range) === "this"
    ? `No Listens ${PHRASES[range]}.`
    : `No Listens in the ${PHRASES[range]}.`;
}
