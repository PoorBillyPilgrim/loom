import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import {
  fetchListensAsListener,
  listeningSummaryAsListener,
} from "@/server/listening-as-listener";

// The page imports this file, so the handlers' server-only code stays in listening-as-listener.ts
export const getListeningSummary = createServerFn({ method: "GET" }).handler(
  () => listeningSummaryAsListener(getRequest()),
);

export const fetchListens = createServerFn({ method: "POST" }).handler(() =>
  fetchListensAsListener(getRequest()),
);
