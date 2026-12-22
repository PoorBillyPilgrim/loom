import { queryOptions } from "@tanstack/react-query";
import { getMatchProgress } from "@/server/match";

export function matchProgressQuery() {
  return queryOptions({
    queryKey: ["match-progress"],
    queryFn: () => getMatchProgress(),
    retry: false,
  });
}
