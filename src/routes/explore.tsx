import {
  Alert,
  Avatar,
  Button,
  Card,
  CloseButton,
  Container,
  Group,
  Select,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { XIcon } from "@phosphor-icons/react";
import {
  isListenBrainzError,
  type ListenBrainzErrorCode,
  type LoomErrorCode,
} from "@/core/errors";
import type { Seed } from "@/core/seeds";
import { seedCandidatesQuery } from "@/queries/seeds";
import { getLoginState } from "@/server/session";
import type { SpotifyTimeRange } from "@/core/time-range";
import {
  ExploreSearch,
  TIME_RANGE_OPTIONS,
  emptySeedsMessage,
  hideTimeRangeWhileSearching,
  isSearching,
} from "@/ui/explore-search";
import { LogoutButton } from "@/ui/LogoutButton";

const SPOTIFY_MESSAGES: Record<string, { color: string; text: string }> = {
  expired: { color: "yellow", text: "That link expired. Try again." },
  limited: {
    color: "yellow",
    text: "Spotify access is limited to five Listeners.",
  },
  denied: { color: "gray", text: "Spotify connection was cancelled." },
  taken: {
    color: "yellow",
    text: "That Spotify account is already connected to another Listener.",
  },
  failed: { color: "red", text: "Connecting Spotify failed. Try again." },
};

// Seeds come from Spotify, so ListenBrainz, Ollama and Owner-only errors never reach Explore yet
const SEED_ERRORS: Record<
  Exclude<
    LoomErrorCode,
    ListenBrainzErrorCode | "ollama_unavailable" | "not_owner"
  >,
  ReactNode
> = {
  not_signed_in: (
    <Alert color="red">You've been signed out. Sign in again.</Alert>
  ),
  spotify_not_connected: (
    <Button component="a" href="/connect/spotify" w="fit-content">
      Connect Spotify
    </Button>
  ),
  spotify_needs_reconnect: (
    <Alert color="yellow">
      <Stack gap="xs" align="flex-start">
        <Text size="sm">
          Spotify's access to your account ran out after 6 months. Reconnect to
          keep using it.
        </Text>
        <Button component="a" href="/connect/spotify">
          Reconnect Spotify
        </Button>
      </Stack>
    </Alert>
  ),
  spotify_quota_exceeded: (
    <Alert color="red">
      Loom has used up its Spotify quota for now. Try again later.
    </Alert>
  ),
  spotify_rate_limited: (
    <Alert color="red">Spotify is busy. Try again in a minute.</Alert>
  ),
  spotify_unavailable: (
    <Alert color="red">Spotify isn't responding. Try again later.</Alert>
  ),
};

const SEEDS_FAILED = (
  <Alert color="red">Loading Seeds failed. Try again.</Alert>
);

export const Route = createFileRoute("/explore")({
  validateSearch: ExploreSearch,
  search: {
    middlewares: [
      ({ search, next }) => hideTimeRangeWhileSearching(next(search)),
    ],
  },
  loaderDeps: ({ search }) => ({ q: search.q, timeRange: search.time_range }),
  beforeLoad: async () => {
    const { loggedIn } = await getLoginState();
    if (!loggedIn) throw redirect({ to: "/" });
  },
  loader: async ({ context, deps }) => {
    const result = await context.queryClient.query(
      seedCandidatesQuery(deps.q, deps.timeRange),
    );
    if (!result.ok && result.error === "not_signed_in") {
      throw redirect({ to: "/" });
    }
  },
  component: Explore,
  pendingComponent: ExplorePending,
});

// Shown when Spotify is slow, e.g. a token renewal plus a Retry-After wait
function ExplorePending() {
  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Title order={1}>Explore</Title>
        <Skeleton height={36} />
        <SimpleGrid cols={{ base: 2, sm: 3 }}>
          {Array.from({ length: 6 }, (_, index) => (
            <Card key={index} withBorder padding="sm">
              <Stack align="center" gap="xs">
                <Skeleton height={84} width={84} radius="sm" />
                <Skeleton height={12} width="70%" />
              </Stack>
            </Card>
          ))}
        </SimpleGrid>
      </Stack>
    </Container>
  );
}

function Explore() {
  const { spotify, q, time_range } = Route.useSearch();
  const { data: result } = useSuspenseQuery(seedCandidatesQuery(q, time_range));
  const message = spotify ? SPOTIFY_MESSAGES[spotify] : undefined;

  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={1}>Explore</Title>
          <Group>
            <Button component={Link} to="/conversation" variant="default">
              Conversation
            </Button>
            <Button component={Link} to="/connections" variant="default">
              Connections
            </Button>
            <LogoutButton />
          </Group>
        </Group>
        {message && <Alert color={message.color}>{message.text}</Alert>}
        {result.ok ? (
          <>
            <SeedSearch key={q ?? ""} q={q} />
            <SeedList
              seeds={result.value}
              q={q?.trim()}
              timeRange={time_range}
            />
          </>
        ) : isListenBrainzError(result.error) ||
          result.error === "ollama_unavailable" ||
          result.error === "not_owner" ? (
          SEEDS_FAILED
        ) : (
          SEED_ERRORS[result.error]
        )}
      </Stack>
    </Container>
  );
}

function SeedSearch({ q }: { q?: string }) {
  const navigate = Route.useNavigate();
  const [value, setValue] = useState(q ?? "");

  return (
    <form
      method="get"
      action="/explore"
      onSubmit={event => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("q");
        const search = typeof value === "string" ? value : "";
        void navigate({ search: { q: search || undefined } });
      }}
    >
      <Group align="flex-end">
        <TextInput
          name="q"
          label="Find an artist to explore from"
          placeholder="e.g. Big Thief"
          value={value}
          onChange={event => setValue(event.currentTarget.value)}
          style={{ flex: 1 }}
          rightSectionPointerEvents="all"
          rightSection={
            value && (
              <CloseButton
                icon={<XIcon />}
                aria-label="Clear search"
                onClick={() => {
                  setValue("");
                  void navigate({ search: {} });
                }}
              />
            )
          }
        />
        <Button type="submit">Search</Button>
      </Group>
    </form>
  );
}

function SeedList({
  seeds,
  q,
  timeRange,
}: {
  seeds: Seed[];
  q?: string;
  timeRange: SpotifyTimeRange;
}) {
  const navigate = Route.useNavigate();
  const noSearchResults = Boolean(q) && seeds.length === 0;

  return (
    <Stack gap="xs">
      {!noSearchResults && (
        <Group justify="space-between" align="flex-end">
          <Text fw={500}>
            {q ? `Artists matching “${q}”` : "Your top artists"}
          </Text>
          {!isSearching(q) && (
            <Select
              style={{ width: 150 }}
              label="Time Range"
              value={timeRange}
              allowDeselect={false}
              onChange={value =>
                void navigate({
                  search: { time_range: value ?? "short_term" },
                })
              }
              data={TIME_RANGE_OPTIONS}
            />
          )}
        </Group>
      )}

      {seeds.length === 0 ? (
        <Text c="dimmed">{emptySeedsMessage(q, timeRange)}</Text>
      ) : (
        <SimpleGrid cols={{ base: 2, sm: 3 }}>
          {seeds.map(seed => (
            <Card key={seed.spotifyId} withBorder padding="sm">
              <Stack align="center" gap="xs">
                <Avatar
                  src={seed.imageUrl}
                  name={seed.name}
                  alt=""
                  size="xl"
                  radius="sm"
                />
                <Text size="sm" ta="center">
                  {seed.name}
                </Text>
              </Stack>
            </Card>
          ))}
        </SimpleGrid>
      )}
    </Stack>
  );
}
