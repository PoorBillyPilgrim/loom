import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { type } from "arktype";
import { Range } from "@/core/range";
import { TimeZone } from "@/core/time-zone";
import {
  fetchListensAsListener,
  listeningSummaryAsListener,
  topListsAsListener,
} from "@/server/listening-as-listener";

// The page imports this file, so the handlers' server-only code stays in listening-as-listener.ts
export const getListeningSummary = createServerFn({ method: "GET" }).handler(
  () => listeningSummaryAsListener(getRequest()),
);

export const fetchListens = createServerFn({ method: "POST" }).handler(() =>
  fetchListensAsListener(getRequest()),
);

// Ranges are in the Listener's time zone, which only the browser knows
export const topListsInput = type({ range: Range, timeZone: TimeZone });

export type TopListsInput = typeof topListsInput.infer;

export const getTopLists = createServerFn({ method: "GET" })
  .validator(topListsInput)
  .handler(({ data }) => topListsAsListener(getRequest(), data));
