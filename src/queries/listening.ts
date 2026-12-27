import { queryOptions } from "@tanstack/react-query";
import type { Range } from "@/core/range";
import type { TimeZone } from "@/core/time-zone";
import { getListeningSummary, getTopLists } from "@/server/listening";

export function listeningSummaryQuery() {
  return queryOptions({
    queryKey: ["listening-summary"],
    queryFn: () => getListeningSummary(),
    retry: false,
  });
}

// Every Range's Top Lists, e.g. to reload them after a fetch
export const TOP_LISTS_KEY = "top-lists";

export function topListsQuery(range: Range, timeZone: TimeZone) {
  return queryOptions({
    queryKey: [TOP_LISTS_KEY, range, timeZone],
    queryFn: () => getTopLists({ data: { range, timeZone } }),
    retry: false,
  });
}
