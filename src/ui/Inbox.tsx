import { Alert, Stack } from "@mantine/core";
import {
  useMutation,
  useMutationState,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { Result, SpotifyErrorCode } from "@/core/errors";
import type { InboxItem } from "@/core/inbox";
import type { Sending } from "@/core/triage";
import { inboxQuery, notSentQuery } from "@/queries/inbox";
import {
  dismissRecommendation,
  keepRecommendation,
  retrySendingToSpotify,
} from "@/server/inbox";
import { InboxList } from "@/ui/InboxList";
import { NotSentList } from "@/ui/NotSentList";
import { SPOTIFY_ERRORS } from "@/ui/SpotifyErrors";

const TRIAGE_KEY = ["triage"];

/** The Inbox page: Recommendations to Triage, and Kept Artists Spotify didn't get */
export function Inbox() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: result } = useSuspenseQuery(inboxQuery());
  const { data: notSent } = useSuspenseQuery(notSentQuery());
  const [message, setMessage] = useState<string | null>(null);
  const [spotifyError, setSpotifyError] = useState<SpotifyErrorCode | null>(
    null,
  );

  async function settle(
    answer: Result<Sending | void> | undefined,
    failed: string,
  ) {
    if (answer && !answer.ok && answer.error === "not_signed_in") {
      await navigate({ to: "/" });
      return;
    }
    if (!answer?.ok) setMessage(failed);
    else if (answer.value) {
      setSpotifyError(answer.value.sent ? null : answer.value.error);
    }
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: inboxQuery().queryKey,
        exact: true,
      }),
      queryClient.invalidateQueries({ queryKey: notSentQuery().queryKey }),
    ]);
  }

  // A card stays hidden until the reloaded Inbox no longer has it
  const keep = useMutation({
    mutationKey: TRIAGE_KEY,
    mutationFn: (item: InboxItem) =>
      keepRecommendation({ data: { mbid: item.mbid } }),
    onMutate: () => setMessage(null),
    onSettled: (answer, _error, item) =>
      settle(answer, `Keeping ${item.name} failed. Try again.`),
  });
  const dismiss = useMutation({
    mutationKey: TRIAGE_KEY,
    mutationFn: (item: InboxItem) =>
      dismissRecommendation({ data: { mbid: item.mbid } }),
    onMutate: () => setMessage(null),
    onSettled: (answer, _error, item) =>
      settle(answer, `Dismissing ${item.name} failed. Try again.`),
  });
  const retry = useMutation({
    mutationFn: (item: InboxItem) =>
      retrySendingToSpotify({ data: { mbid: item.mbid } }),
    onMutate: () => setMessage(null),
    onSettled: (answer, _error, item) =>
      settle(answer, `Sending ${item.name} to Spotify failed. Try again.`),
  });

  // Keep and Dismiss feel instant: a card leaves as soon as it's clicked
  const beingTriaged = new Set(
    useMutationState({
      filters: { mutationKey: TRIAGE_KEY, status: "pending" },
      select: mutation => (mutation.state.variables as InboxItem).mbid,
    }),
  );

  return (
    <Stack gap="md">
      {message && <Alert color="red">{message}</Alert>}
      {result.ok ? (
        <InboxList
          items={result.value.filter(item => !beingTriaged.has(item.mbid))}
          onKeep={item => keep.mutate(item)}
          onDismiss={item => dismiss.mutate(item)}
        />
      ) : (
        <Alert color="red">Loading your Inbox failed. Try again.</Alert>
      )}
      {notSent.ok && (
        <NotSentList
          items={notSent.value}
          notice={spotifyError && SPOTIFY_ERRORS[spotifyError]}
          onRetry={item => retry.mutate(item)}
        />
      )}
    </Stack>
  );
}
