import { describe, expect, it } from "vitest";
import { type Range, rangeBounds } from "@/core/range";

const LOS_ANGELES = "America/Los_Angeles";
// Saturday Dec 26, 11:00 in Los Angeles
const NOW = new Date("2026-12-26T19:00:00Z");

const startOf = (range: Range, timeZone = LOS_ANGELES, now = NOW) =>
  rangeBounds(range, timeZone, now)?.start.toISOString();

describe("rangeBounds", () => {
  it.each([
    // Local midnight in Los Angeles is 08:00 UTC in winter
    ["this_week", "2026-12-21T08:00:00.000Z"],
    ["last_7_days", "2026-12-20T08:00:00.000Z"],
    ["this_month", "2026-12-01T08:00:00.000Z"],
    ["last_30_days", "2026-11-27T08:00:00.000Z"],
    ["this_year", "2026-01-01T08:00:00.000Z"],
    ["last_365_days", "2025-12-27T08:00:00.000Z"],
  ] as const)("starts %s at local midnight, %s", (range, start) => {
    expect(startOf(range)).toBe(start);
  });

  it.each([
    "this_week",
    "last_7_days",
    "this_month",
    "last_30_days",
    "this_year",
    "last_365_days",
  ] as const)("ends %s now", range => {
    expect(rangeBounds(range, LOS_ANGELES, NOW)?.end).toEqual(NOW);
  });

  it("has no bounds for all time", () => {
    expect(rangeBounds("all_time", LOS_ANGELES, NOW)).toBeNull();
  });

  it("starts this week on the Monday before a Sunday", () => {
    expect(
      startOf("this_week", LOS_ANGELES, new Date("2026-12-27T19:00:00Z")),
    ).toBe("2026-12-21T08:00:00.000Z");
  });

  it("starts this week today on a Monday", () => {
    expect(
      startOf("this_week", LOS_ANGELES, new Date("2026-12-21T19:00:00Z")),
    ).toBe("2026-12-21T08:00:00.000Z");
  });

  // 30 × 24 hours back would land an hour off, at 23:00 the day before
  it("counts whole local days back across a daylight saving change", () => {
    expect(
      startOf("last_30_days", LOS_ANGELES, new Date("2026-11-15T20:00:00Z")),
    ).toBe("2026-10-17T07:00:00.000Z");
  });

  // Chile's clocks jump from 23:59 to 01:00, so Sep 6 starts at 01:00
  it("starts a day at its first moment when daylight saving skips midnight", () => {
    expect(
      startOf(
        "last_7_days",
        "America/Santiago",
        new Date("2026-09-12T15:00:00Z"),
      ),
    ).toBe("2026-09-06T04:00:00.000Z");
  });

  it("uses the Listener's date, not UTC's, ahead of UTC", () => {
    // Already Jan 1, 01:00 in Tokyo
    expect(
      startOf("this_year", "Asia/Tokyo", new Date("2026-12-31T16:00:00Z")),
    ).toBe("2026-12-31T15:00:00.000Z");
  });
});
