import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { listeningSummaryQuery, TOP_LISTS_KEY } from "@/queries/listening";
import { fetchListens } from "@/server/listening";

/** Fetches new Listens once when the page opens, then shows the new numbers */
export function useFetchOnOpen(listenBrainzLinked: boolean) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const fetching = useMutation({
    mutationFn: () => fetchListens(),
    onSuccess: async result => {
      if (!result.ok && result.error === "not_signed_in") {
        await navigate({ to: "/" });
      }
    },
    // A fetch that fails partway keeps the pages it got, so the numbers can change either way
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: listeningSummaryQuery().queryKey,
        }),
        queryClient.invalidateQueries({ queryKey: [TOP_LISTS_KEY] }),
      ]),
  });

  const started = useRef(false);
  const { mutate } = fetching;
  useEffect(() => {
    if (!listenBrainzLinked || started.current) return;
    started.current = true;
    mutate();
  }, [listenBrainzLinked, mutate]);

  return fetching;
}
