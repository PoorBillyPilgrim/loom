import { queryOptions } from "@tanstack/react-query";
import { getInbox } from "@/server/inbox";

export function inboxQuery() {
  return queryOptions({
    queryKey: ["inbox"],
    queryFn: () => getInbox(),
    retry: false,
  });
}
