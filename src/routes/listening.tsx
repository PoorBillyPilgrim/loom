import {
  Alert,
  Anchor,
  Card,
  Container,
  Group,
  Loader,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import {
  Link,
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import type { LoomErrorCode } from "@/core/errors";
import type { ListeningSummary } from "@/core/listening";
import { MESSAGES } from "@/core/messages";
import { listeningSummaryQuery } from "@/queries/listening";
import { fetchListens } from "@/server/listening";
import { getLoginState } from "@/server/session";
import { count, formatDate } from "@/ui/format";
import { LogoutButton } from "@/ui/LogoutButton";

const FETCH_FAILED = "Fetching new Listens failed. Try again.";

const FETCH_ERRORS: Partial<Record<LoomErrorCode, string>> = MESSAGES;

export const Route = createFileRoute("/listening")({
  beforeLoad: async () => {
    const { loggedIn } = await getLoginState();
    if (!loggedIn) throw redirect({ to: "/" });
  },
  loader: async ({ context }) => {
    const result = await context.queryClient.query(listeningSummaryQuery());
    if (!result.ok && result.error === "not_signed_in") {
      throw redirect({ to: "/" });
    }
  },
  component: ListeningPage,
});

function ListeningPage() {
  const { data: result } = useSuspenseQuery(listeningSummaryQuery());

  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={1}>Listening</Title>
          <LogoutButton />
        </Group>
        {result.ok ? (
          <ListensCard summary={result.value} />
        ) : (
          <Alert color="red">Loom couldn't load your Listens. Try again.</Alert>
        )}
      </Stack>
    </Container>
  );
}

function ListensCard({ summary }: { summary: ListeningSummary }) {
  const fetching = useFetchOnOpen(summary.listenBrainzLinked);

  let status: ReactNode = null;
  if (!summary.listenBrainzLinked) {
    status = (
      <Alert color="yellow">
        <Anchor component={Link} to="/connections">
          Link ListenBrainz
        </Anchor>{" "}
        to keep your Listens current.
      </Alert>
    );
  } else if (fetching.isPending) {
    status = (
      <Group gap="xs">
        <Loader size="xs" />
        <Text size="sm">Fetching new Listens…</Text>
      </Group>
    );
  } else if (fetching.isError) {
    status = <Alert color="red">{FETCH_FAILED}</Alert>;
  } else if (fetching.data && !fetching.data.ok) {
    status = (
      <Alert color="red">
        {FETCH_ERRORS[fetching.data.error] ?? FETCH_FAILED}
      </Alert>
    );
  }

  return (
    <Card withBorder>
      <Stack gap="sm">
        <Text>
          {summary.listens === 0 || !summary.newestListenAt
            ? "No Listens yet."
            : `${count(summary.listens, "Listen")}, the newest on ${formatDate(summary.newestListenAt)}.`}
        </Text>
        {summary.fetchedAt && (
          <Text size="sm" c="dimmed">
            Last fetched from ListenBrainz{" "}
            {summary.fetchedAt.toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
            .
          </Text>
        )}
        {status}
      </Stack>
    </Card>
  );
}

/** Fetches new Listens once when the page opens, then shows the new numbers */
function useFetchOnOpen(listenBrainzLinked: boolean) {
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
      queryClient.invalidateQueries({
        queryKey: listeningSummaryQuery().queryKey,
      }),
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
