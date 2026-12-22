import { queryOptions } from "@tanstack/react-query";
import { getListeningSummary } from "@/server/listening";

export function listeningSummaryQuery() {
  return queryOptions({
    queryKey: ["listening-summary"],
    queryFn: () => getListeningSummary(),
    retry: false,
  });
}
