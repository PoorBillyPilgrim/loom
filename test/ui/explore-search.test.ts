import { describe, expect, it } from "vitest";
import {
  ExploreSearch,
  emptySeedsMessage,
  hideTimeRangeWhileSearching,
  isSearching,
} from "@/ui/explore-search";

describe("emptySeedsMessage", () => {
  it("says no artists matched the search", () => {
    expect(emptySeedsMessage("big thief", "short_term")).toBe(
      "No artists found for “big thief”.",
    );
  });

  it("quotes the search without surrounding spaces", () => {
    expect(emptySeedsMessage("  big thief ", "long_term")).toBe(
      "No artists found for “big thief”.",
    );
  });

  it("suggests a longer time range when the last month is empty", () => {
    expect(emptySeedsMessage(undefined, "short_term")).toBe(
      "Spotify has no top artists for you from the last month. Try a longer time range, or search for an artist.",
    );
  });

  it("suggests a longer time range when the last 6 months are empty", () => {
    expect(emptySeedsMessage(undefined, "medium_term")).toBe(
      "Spotify has no top artists for you from the last 6 months. Try a longer time range, or search for an artist.",
    );
  });

  // There's no longer range to try
  it("only suggests searching when the last year is empty", () => {
    expect(emptySeedsMessage(undefined, "long_term")).toBe(
      "Spotify has no top artists for you from the last year. Search for an artist instead.",
    );
  });

  it.each(["", "   "])("treats a blank search (%j) as top artists", q => {
    expect(emptySeedsMessage(q, "medium_term")).toBe(
      "Spotify has no top artists for you from the last 6 months. Try a longer time range, or search for an artist.",
    );
  });
});

describe("ExploreSearch", () => {
  it("defaults to the last month when the URL has no time range", () => {
    expect(ExploreSearch({})).toEqual({ time_range: "short_term" });
  });

  it.each(["short_term", "medium_term", "long_term"])(
    "keeps the %s time range",
    timeRange => {
      expect(ExploreSearch({ time_range: timeRange })).toEqual({
        time_range: timeRange,
      });
    },
  );

  // e.g. an old bookmark or a hand-edited URL
  it.each(["all_time", "", "SHORT_TERM", 5, null])(
    "falls back to the last month for an unknown time range (%j)",
    timeRange => {
      expect(ExploreSearch({ time_range: timeRange })).toEqual({
        time_range: "short_term",
      });
    },
  );

  it("keeps the search and Spotify message when the time range is unknown", () => {
    expect(
      ExploreSearch({
        spotify: "expired",
        q: "big thief",
        time_range: "all_time",
      }),
    ).toEqual({ spotify: "expired", q: "big thief", time_range: "short_term" });
  });
});

describe("isSearching", () => {
  it("is true when the Listener typed a search", () => {
    expect(isSearching("big thief")).toBe(true);
  });

  it.each([undefined, "", "   "])("is false for %j", q => {
    expect(isSearching(q)).toBe(false);
  });
});

describe("hideTimeRangeWhileSearching", () => {
  it("drops a picked time range while searching", () => {
    expect(
      hideTimeRangeWhileSearching({ q: "big thief", time_range: "long_term" }),
    ).toEqual({ q: "big thief" });
  });

  it("drops the default time range while searching", () => {
    expect(
      hideTimeRangeWhileSearching({ q: "big thief", time_range: "short_term" }),
    ).toEqual({ q: "big thief" });
  });

  it("keeps the time range for top artists", () => {
    expect(hideTimeRangeWhileSearching({ time_range: "long_term" })).toEqual({
      time_range: "long_term",
    });
  });

  it("treats an empty search as no search", () => {
    expect(
      hideTimeRangeWhileSearching({ q: "", time_range: "long_term" }),
    ).toEqual({ q: "", time_range: "long_term" });
  });

  it("treats a blank search as no search", () => {
    expect(
      hideTimeRangeWhileSearching({ q: "   ", time_range: "long_term" }),
    ).toEqual({ q: "   ", time_range: "long_term" });
  });

  it("keeps other search params while searching", () => {
    expect(
      hideTimeRangeWhileSearching({
        spotify: "expired",
        q: "big thief",
        time_range: "medium_term",
      }),
    ).toEqual({ spotify: "expired", q: "big thief" });
  });
});
