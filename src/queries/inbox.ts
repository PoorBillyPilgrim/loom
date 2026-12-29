import { queryOptions } from "@tanstack/react-query";
import { getInbox, getNotSent } from "@/server/inbox";

export function inboxQuery() {
  return queryOptions({
    queryKey: ["inbox"],
    queryFn: () => getInbox(),
    retry: false,
  });
}

/** Kept Artists Spotify hasn't got yet */
export function notSentQuery() {
  return queryOptions({
    queryKey: ["inbox", "not-sent"],
    queryFn: () => getNotSent(),
    retry: false,
  });
}
