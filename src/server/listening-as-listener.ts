import type { Result } from "@/core/errors";
import { fetchNewListens, type ListensFetch } from "@/core/fetch-listens";
import { listeningSummary, type ListeningSummary } from "@/core/listening";
import { asListener } from "@/server/as-listener";

/** The Listening page's summary for the Listener whose session the request carries */
export function listeningSummaryAsListener(
  request: Request,
): Promise<Result<ListeningSummary>> {
  return asListener(request, listeningSummary);
}

/** Fetches new Listens for the Listener whose session the request carries */
export function fetchListensAsListener(
  request: Request,
): Promise<Result<ListensFetch>> {
  return asListener(request, ctx => fetchNewListens(ctx));
}
