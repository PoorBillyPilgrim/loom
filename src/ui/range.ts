import { type } from "arktype";
import { Range } from "@/core/range";

export type Span = "week" | "month" | "year" | "all_time";
export type Side = "this" | "last";

// all_time sits on Last, where the greyed-out second control rests
const CHOICES: Record<
  Range,
  { span: Span; side: Side; label: string; phrase: string }
> = {
  this_week: {
    span: "week",
    side: "this",
    label: "This week",
    phrase: "this week so far",
  },
  last_7_days: {
    span: "week",
    side: "last",
    label: "Last 7 days",
    phrase: "last 7 days",
  },
  this_month: {
    span: "month",
    side: "this",
    label: "This month",
    phrase: "this month so far",
  },
  last_30_days: {
    span: "month",
    side: "last",
    label: "Last 30 days",
    phrase: "last 30 days",
  },
  this_year: {
    span: "year",
    side: "this",
    label: "This year",
    phrase: "this year so far",
  },
  last_365_days: {
    span: "year",
    side: "last",
    label: "Last 365 days",
    phrase: "last 365 days",
  },
  all_time: {
    span: "all_time",
    side: "last",
    label: "All time",
    phrase: "all time",
  },
};

const RANGES = Object.keys(CHOICES) as Range[];

export function spanOf(range: Range): Span {
  return CHOICES[range].span;
}

export function sideOf(range: Range): Side {
  return CHOICES[range].side;
}

export function rangeOf(span: Span, side: Side): Range {
  if (span === "all_time") return "all_time";
  return (
    RANGES.find(
      range => CHOICES[range].span === span && CHOICES[range].side === side,
    ) ?? "all_time"
  );
}

// An old bookmark or hand-edited URL shouldn't break the page
const RangeOrDefault = type("unknown").pipe((value): Range =>
  Range.allows(value) ? value : "last_30_days",
);

export const ListeningSearch = type({
  range: RangeOrDefault.default("last_30_days"),
});

/** e.g. "this week so far", for "Top Artists · this week so far" */
export function rangePhrase(range: Range): string {
  return CHOICES[range].phrase;
}

/** e.g. "Last 7 days", on the second Range control */
export function rangeLabel(range: Range): string {
  return CHOICES[range].label;
}

export function noListensMessage(range: Range): string {
  if (range === "all_time") return "No Listens yet.";
  return sideOf(range) === "this"
    ? `No Listens ${rangePhrase(range)}.`
    : `No Listens in the ${rangePhrase(range)}.`;
}
