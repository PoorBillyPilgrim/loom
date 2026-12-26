import {
  Alert,
  Anchor,
  Card,
  Container,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import {
  useMutation,
  useQuery,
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
import type { Range } from "@/core/range";
import type { TopLists, TopRow } from "@/core/top-lists";
import {
  listeningSummaryQuery,
  TOP_LISTS_KEY,
  topListsQuery,
} from "@/queries/listening";
import { fetchListens } from "@/server/listening";
import { getLoginState } from "@/server/session";
import { formatDate, formatDateTime, pluralize } from "@/ui/format";
import { LogoutButton } from "@/ui/LogoutButton";
import {
  ListeningSearch,
  noListensMessage,
  periodOf,
  rangeOf,
  rangePhrase,
  sideOf,
  type Period,
  type Side,
} from "@/ui/range";

const FETCH_FAILED = "Fetching new Listens failed. Try again.";

const PERIODS: { label: string; value: Period }[] = [
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
  { label: "Year", value: "year" },
  { label: "All time", value: "all_time" },
];

const SIDES: Record<Exclude<Period, "all_time">, Record<Side, string>> = {
  week: { this: "This week", last: "Last 7 days" },
  month: { this: "This month", last: "Last 30 days" },
  year: { this: "This year", last: "Last 365 days" },
};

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
        <RangeControls />
        {/* Ranges need the browser's time zone, so Top Lists load there */}
        <ClientOnly fallback={<CenteredLoader />}>
          <TopListsSection />
        </ClientOnly>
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

function CenteredLoader() {
  return (
    <Group justify="center" py="md">
      <Loader />
    </Group>
  );
}

function RangeControls() {
  const { range } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const period = periodOf(range);
  const side = sideOf(range);
  // All time greys out the Month pair
  const sides = SIDES[period === "all_time" ? "month" : period];
  const choose = (next: Range) => void navigate({ search: { range: next } });

  return (
    <Group>
      <SegmentedControl
        aria-label="Period"
        data={PERIODS}
        value={period}
        onChange={next => choose(rangeOf(next, side))}
      />
      <SegmentedControl
        aria-label="Range"
        data={[
          { label: sides.this, value: "this" as const },
          { label: sides.last, value: "last" as const },
        ]}
        value={side}
        disabled={period === "all_time"}
        onChange={next => choose(rangeOf(period, next))}
      />
    </Group>
  );
}

function TopListsSection() {
  const { range } = Route.useSearch();
  const navigate = useNavigate();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const {
    data: result,
    isPending,
    isError,
  } = useQuery(topListsQuery(range, timeZone));
  const signedOut = result?.ok === false && result.error === "not_signed_in";
  useEffect(() => {
    if (signedOut) void navigate({ to: "/" });
  }, [signedOut, navigate]);

  if (isPending) return <CenteredLoader />;
  if (isError || !result.ok) {
    return (
      <Alert color="red">Loom couldn't load your Top Lists. Try again.</Alert>
    );
  }
  return <TopListCards lists={result.value} range={range} />;
}

function TopListCards({ lists, range }: { lists: TopLists; range: Range }) {
  const { artists, albums, tracks } = lists;
  // Listens without an album name still count for Artists and Tracks, so only Albums can be empty alone
  if (artists.length === 0) {
    return (
      <Card withBorder>
        <Text>{noListensMessage(range)}</Text>
      </Card>
    );
  }

  const phrase = rangePhrase(range);
  return (
    <>
      <TopListCard
        title={`Top Artists · ${phrase}`}
        heading="Artist"
        rows={artists}
      />
      <TopListCard
        title={`Top Albums · ${phrase}`}
        heading="Album"
        rows={albums}
        withArtist
        empty="None of these Listens have an album name."
      />
      <TopListCard
        title={`Top Tracks · ${phrase}`}
        heading="Track"
        rows={tracks}
        withArtist
      />
    </>
  );
}

function TopListCard({
  title,
  heading,
  rows,
  withArtist = false,
  empty,
}: {
  title: string;
  heading: string;
  rows: TopRow[];
  withArtist?: boolean;
  empty?: string;
}) {
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Title order={2} size="h3">
          {title}
        </Title>
        {rows.length === 0 ? (
          <Text size="sm" c="dimmed">
            {empty}
          </Text>
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>#</Table.Th>
                <Table.Th>{heading}</Table.Th>
                {withArtist && <Table.Th>Artist</Table.Th>}
                <Table.Th ta="right">Listens</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((row, index) => (
                <Table.Tr key={row.key}>
                  <Table.Td>{index + 1}</Table.Td>
                  <Table.Td>{row.name}</Table.Td>
                  {withArtist && <Table.Td>{row.artist}</Table.Td>}
                  <Table.Td ta="right">{row.listens.toLocaleString()}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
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
