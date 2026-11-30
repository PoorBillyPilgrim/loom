import { queryOptions } from "@tanstack/react-query";
import { getConnections } from "@/server/connections";

export function connectionsQuery() {
  return queryOptions({
    queryKey: ["connections"],
    queryFn: () => getConnections(),
    retry: false,
  });
}

// Show cached Connections right away. The Connections page refreshes them in the background
export function connectionsLoaderQuery() {
  return queryOptions({ ...connectionsQuery(), staleTime: "static" });
}
