import { queryOptions } from "@tanstack/react-query";
import { getConnections } from "@/server/connections";

export function connectionsQuery() {
  return queryOptions({
    queryKey: ["connections"],
    queryFn: () => getConnections(),
    retry: false,
  });
}
