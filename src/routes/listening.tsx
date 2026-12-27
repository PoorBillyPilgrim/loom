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
  ClientOnly,
  Link,
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import type { ListeningSummary } from "@/core/listening";
import { messageFor } from "@/core/messages";
import { listeningSummaryQuery, TOP_LISTS_KEY } from "@/queries/listening";
import { fetchListens } from "@/server/listening";
import { getLoginState } from "@/server/session";
import { formatDate, formatDateTime, pluralize } from "@/ui/format";
import { LogoutButton } from "@/ui/LogoutButton";
import { ListeningSearch } from "@/ui/range";
import { RangeControls } from "@/ui/RangeControls";
import { TopListsSection } from "@/ui/TopLists";

const FETCH_FAILED = "Fetching new Listens failed. Try again.";

export const Route = createFileRoute("/listening")({
  validateSearch: ListeningSearch,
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
  const { range } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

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
        <RangeControls
          range={range}
          onChange={next => void navigate({ search: { range: next } })}
        />
        <TopListsSection range={range} />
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
        {messageFor(fetching.data.error) ?? FETCH_FAILED}
      </Alert>
    );
  }

  return (
    <Card withBorder>
      <Stack gap="sm">
        {/* The server formats in UTC, so dates wait for the browser's time zone */}
        <Text>
          {summary.listens === 0 || !summary.newestListenAt ? (
            "No Listens yet."
          ) : (
            <>
              {pluralize(summary.listens, "Listen")}, the newest on{" "}
              <ClientOnly>{formatDate(summary.newestListenAt)}</ClientOnly>.
            </>
          )}
        </Text>
        {summary.fetchedAt && (
          <Text size="sm" c="dimmed">
            Last fetched from ListenBrainz{" "}
            <ClientOnly>{formatDateTime(summary.fetchedAt)}</ClientOnly>.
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
