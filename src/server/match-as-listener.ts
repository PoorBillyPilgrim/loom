import type { Result } from "@/core/errors";
import {
  matchProgress,
  matchStreamingHistory,
  type MatchProgress,
} from "@/core/match-streaming-history";
import { asListener } from "@/server/as-listener";

/** Matching progress for the Listener whose session the request carries */
export function matchProgressAsListener(
  request: Request,
): Promise<Result<MatchProgress>> {
  return asListener(request, matchProgress);
}

/** One matching step as the Listener whose session the request carries */
export function matchStepAsListener(
  request: Request,
): Promise<Result<MatchProgress>> {
  return asListener(request, ctx => matchStreamingHistory(ctx));
}
