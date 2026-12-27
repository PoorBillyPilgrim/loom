import { type } from "arktype";

function isTimeZone(zone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** An IANA time zone as the browser reports it, e.g. "America/Denver" */
export const TimeZone = type("string").narrow(
  (zone, ctx) => isTimeZone(zone) || ctx.mustBe("a time zone"),
);
export type TimeZone = typeof TimeZone.infer;
