import { describe, expect, it } from "vitest";
import {
  anchorOf,
  ListeningSearch,
  noListensMessage,
  rangeLabel,
  rangeOf,
  rangePhrase,
  spanOf,
} from "@/ui/range";

describe("the two Range controls", () => {
  it.each([
    ["this_week", "week", "this"],
    ["last_7_days", "week", "last"],
    ["this_month", "month", "this"],
    ["last_30_days", "month", "last"],
    ["this_year", "year", "this"],
    ["last_365_days", "year", "last"],
  ] as const)("shows %s as %s and %s", (range, span, anchor) => {
    expect(spanOf(range)).toBe(span);
    expect(anchorOf(range)).toBe(anchor);
    expect(rangeOf(span, anchor)).toBe(range);
  });

  // The second control is greyed out on the Month pair, at Last 30 days
  it("shows all time as its own span, with the second control on Last", () => {
    expect(spanOf("all_time")).toBe("all_time");
    expect(anchorOf("all_time")).toBe("last");
    expect(rangeOf("all_time", "this")).toBe("all_time");
    expect(rangeOf("all_time", "last")).toBe("all_time");
  });

  it("keeps the anchor when the span changes", () => {
    expect(rangeOf("year", anchorOf("this_week"))).toBe("this_year");
    expect(rangeOf("week", anchorOf("last_30_days"))).toBe("last_7_days");
  });

  it("picks Last when leaving all time", () => {
    expect(rangeOf("month", anchorOf("all_time"))).toBe("last_30_days");
  });
});

describe("ListeningSearch", () => {
  it("keeps a Range from the URL", () => {
    expect(ListeningSearch({ range: "this_week" })).toEqual({
      range: "this_week",
    });
    expect(ListeningSearch({ range: "all_time" })).toEqual({
      range: "all_time",
    });
  });

  // An old bookmark or hand-edited URL shouldn't break the page
  it.each([{}, { range: "nope" }, { range: "" }, { range: 30 }])(
    "falls back to the last 30 days for %j",
    search => {
      expect(ListeningSearch(search)).toEqual({ range: "last_30_days" });
    },
  );
});

describe("Range wording", () => {
  it.each([
    ["this_week", "this week so far"],
    ["last_7_days", "last 7 days"],
    ["this_month", "this month so far"],
    ["last_30_days", "last 30 days"],
    ["this_year", "this year so far"],
    ["last_365_days", "last 365 days"],
    ["all_time", "all time"],
  ] as const)("names %s in card headings as %j", (range, phrase) => {
    expect(rangePhrase(range)).toBe(phrase);
  });

  it.each([
    ["this_week", "This week"],
    ["last_7_days", "Last 7 days"],
    ["this_month", "This month"],
    ["last_30_days", "Last 30 days"],
    ["this_year", "This year"],
    ["last_365_days", "Last 365 days"],
    ["all_time", "All time"],
  ] as const)("labels %s on the Range control as %j", (range, label) => {
    expect(rangeLabel(range)).toBe(label);
  });

  it.each([
    ["this_week", "No Listens this week so far."],
    ["this_month", "No Listens this month so far."],
    ["this_year", "No Listens this year so far."],
    ["last_7_days", "No Listens in the last 7 days."],
    ["last_30_days", "No Listens in the last 30 days."],
    ["last_365_days", "No Listens in the last 365 days."],
    ["all_time", "No Listens yet."],
  ] as const)("says when %s has no Listens", (range, message) => {
    expect(noListensMessage(range)).toBe(message);
  });
});
