import {
  Alert,
  Anchor,
  Button,
  Card,
  Container,
  Group,
  PasswordInput,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { isListenBrainzError, type ListenBrainzErrorCode } from "@/core/errors";
import { MESSAGES } from "@/core/messages";
import {
  connectionsLoaderQuery,
  connectionsQuery,
} from "@/queries/connections";
import { type Connections, saveListenBrainzToken } from "@/server/connections";
import { getLoginState } from "@/server/session";
import { LogoutButton } from "@/ui/LogoutButton";

// ListenBrainz has no OAuth for other apps, so Listeners copy their user token from here
const LISTENBRAINZ_SETTINGS_URL = "https://listenbrainz.org/settings/";

const CONNECT_ERRORS: Record<ListenBrainzErrorCode, ReactNode> = {
  listenbrainz_token_invalid: (
    <Alert color="yellow">
      ListenBrainz didn't accept that token. Copy your user token from{" "}
      <Anchor href={LISTENBRAINZ_SETTINGS_URL} target="_blank" rel="noreferrer">
        listenbrainz.org/settings
      </Anchor>
      .
    </Alert>
  ),
  listenbrainz_account_taken: (
    <Alert color="yellow">
      That ListenBrainz account is already connected to another Listener.
    </Alert>
  ),
  listenbrainz_rate_limited: (
    <Alert color="red">{MESSAGES.listenbrainz_rate_limited}</Alert>
  ),
  listenbrainz_unavailable: (
    <Alert color="red">{MESSAGES.listenbrainz_unavailable}</Alert>
  ),
  listenbrainz_not_connected: (
    <Alert color="yellow">{MESSAGES.listenbrainz_not_connected}</Alert>
  ),
  listenbrainz_account_not_found: (
    <Alert color="yellow">{MESSAGES.listenbrainz_account_not_found}</Alert>
  ),
};

const CONNECT_FAILED = (
  <Alert color="red">Connecting ListenBrainz failed. Try again.</Alert>
);

export const Route = createFileRoute("/connections")({
  beforeLoad: async () => {
    const { loggedIn } = await getLoginState();
    if (!loggedIn) throw redirect({ to: "/" });
  },
  loader: async ({ context }) => {
    const result = await context.queryClient.query(connectionsLoaderQuery());
    if (!result.ok && result.error === "not_signed_in") {
      throw redirect({ to: "/" });
    }
  },
  component: ConnectionsPage,
});

function ConnectionsPage() {
  const { data: result } = useSuspenseQuery(connectionsQuery());

  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={1}>Connections</Title>
          <LogoutButton />
        </Group>
        {result.ok ? (
          <ListenBrainzSection connection={result.value.listenBrainz} />
        ) : (
          <Alert color="red">
            Loom couldn't load your Connections. Try again.
          </Alert>
        )}
      </Stack>
    </Container>
  );
}

function ListenBrainzSection({
  connection,
}: {
  connection: Connections["listenBrainz"];
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [token, setToken] = useState("");
  const connect = useMutation({
    mutationFn: (pasted: string) =>
      saveListenBrainzToken({ data: { token: pasted } }),
    onSuccess: async result => {
      if (!result.ok) {
        if (result.error === "not_signed_in") await navigate({ to: "/" });
        return;
      }
      setToken("");
      await queryClient.invalidateQueries({
        queryKey: connectionsQuery().queryKey,
      });
    },
  });

  let message: ReactNode = null;
  if (connect.isError) message = CONNECT_FAILED;
  else if (connect.data && !connect.data.ok) {
    const { error } = connect.data;
    if (isListenBrainzError(error)) message = CONNECT_ERRORS[error];
    else if (error !== "not_signed_in") message = CONNECT_FAILED;
  }

  return (
    <Card withBorder>
      <Stack gap="sm">
        <Title order={2} size="h3">
          ListenBrainz
        </Title>
        {connection ? (
          <Text>
            Connected as <strong>{connection.username}</strong>
          </Text>
        ) : (
          <Text size="sm" c="dimmed">
            Loom reads your Listens from ListenBrainz with your user token. Copy
            it from{" "}
            <Anchor
              href={LISTENBRAINZ_SETTINGS_URL}
              target="_blank"
              rel="noreferrer"
            >
              your ListenBrainz settings
            </Anchor>{" "}
            and paste it here.
          </Text>
        )}
        {message}
        <form
          onSubmit={event => {
            event.preventDefault();
            connect.mutate(token);
          }}
        >
          <Group align="flex-end">
            <PasswordInput
              label={
                connection ? "Paste a new token" : "ListenBrainz user token"
              }
              value={token}
              onChange={event => setToken(event.currentTarget.value)}
              autoComplete="off"
              style={{ flex: 1 }}
            />
            <Button type="submit" loading={connect.isPending}>
              Connect ListenBrainz
            </Button>
          </Group>
        </form>
      </Stack>
    </Card>
  );
}
