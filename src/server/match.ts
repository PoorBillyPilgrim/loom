import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import {
  matchProgressAsListener,
  matchStepAsListener,
} from "@/server/match-as-listener";

// The page imports this file, so the handlers' server-only code stays in match-as-listener.ts
export const getMatchProgress = createServerFn({ method: "GET" }).handler(() =>
  matchProgressAsListener(getRequest()),
);

export const runMatchStep = createServerFn({ method: "POST" }).handler(() =>
  matchStepAsListener(getRequest()),
);
