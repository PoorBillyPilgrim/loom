import { type } from "arktype";
import type { TimeZone } from "@/core/time-zone";

// In the order the Listening page offers them
export const RANGES = [
  "this_week",
  "last_7_days",
  "this_month",
  "last_30_days",
  "this_year",
  "last_365_days",
  "all_time",
] as const;

export const Range = type.enumerated(...RANGES);
export type Range = typeof Range.infer;

// A calendar date in the Listener's time zone, month 1-12
type LocalDate = { year: number; month: number; day: number };

function localParts(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const part = (name: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(({ type }) => type === name)?.value);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}

/** How far the zone's clocks are ahead of UTC at an instant, e.g. -8 hours in Los Angeles in winter */
function offsetAt(instant: number, timeZone: string): number {
  const local = localParts(instant, timeZone);
  const wall = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
  );
  // The wall clock reads whole seconds
  return wall - (instant - (instant % 1000));
}

function isOn(instant: number, date: LocalDate, timeZone: string) {
  const local = localParts(instant, timeZone);
  return (
    local.year === date.year &&
    local.month === date.month &&
    local.day === date.day
  );
}

// Where daylight saving skips midnight, e.g. Chile, the day starts at 01:00
function startOfDay(date: LocalDate, timeZone: string): Date {
  const midnight = Date.UTC(date.year, date.month - 1, date.day);
  const first = midnight - offsetAt(midnight, timeZone);
  const second = midnight - offsetAt(first, timeZone);
  const onDate = [first, second]
    .filter(instant => isOn(instant, date, timeZone))
    .sort((a, b) => a - b);
  return new Date(onDate[0] ?? first);
}

// Calendar days, so a daylight saving change in between doesn't shift the result
function addDays({ year, month, day }: LocalDate, days: number): LocalDate {
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

// Weeks start on Monday
function daysSinceMonday({ year, month, day }: LocalDate) {
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

/** The first day of a Range. "Last N days" counts today */
function firstDay(range: Exclude<Range, "all_time">, today: LocalDate) {
  switch (range) {
    case "this_week":
      return addDays(today, -daysSinceMonday(today));
    case "last_7_days":
      return addDays(today, -6);
    case "this_month":
      return { ...today, day: 1 };
    case "last_30_days":
      return addDays(today, -29);
    case "this_year":
      return { ...today, month: 1, day: 1 };
    case "last_365_days":
      return addDays(today, -364);
  }
}

/** When a Range starts and ends in the Listener's time zone, or null for all time */
export function rangeBounds(
  range: Range,
  timeZone: TimeZone,
  now: Date,
): { start: Date; end: Date } | null {
  if (range === "all_time") return null;
  const { year, month, day } = localParts(now.getTime(), timeZone);
  const start = startOfDay(firstDay(range, { year, month, day }), timeZone);
  return { start, end: now };
}
