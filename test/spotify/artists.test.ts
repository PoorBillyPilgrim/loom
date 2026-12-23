import { type } from "arktype";
import { describe, expect, it } from "vitest";
import { SpotifyTimeRange } from "@/core/time-range";

describe("Spotify time range", () => {
  it.each(["short_term", "medium_term", "long_term"])(
    "accepts %s",
    timeRange => {
      expect(SpotifyTimeRange(timeRange)).toBe(timeRange);
    },
  );

  it.each(["forever", "SHORT_TERM", "", 30])("rejects %j", timeRange => {
    expect(SpotifyTimeRange(timeRange)).toBeInstanceOf(type.errors);
  });
});
