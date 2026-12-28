import {
  Alert,
  Anchor,
  Avatar,
  Card,
  Group,
  Loader,
  SimpleGrid,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { isSpotifyError } from "@/core/errors";
import type { Seed } from "@/core/seeds";
import { inboxQuery } from "@/queries/inbox";
import { exploreSeed } from "@/server/explore";
import { explorationFailed, explorationMessage } from "@/ui/exploration";
import { SPOTIFY_ERRORS } from "@/ui/SpotifyErrors";

/** Seed candidates. Clicking one explores from it */
export function SeedCards({ seeds }: { seeds: Seed[] }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const explore = useMutation({
    mutationFn: (seed: Seed) => exploreSeed({ data: { name: seed.name } }),
    onSuccess: async result => {
      if (result.ok) {
        await queryClient.invalidateQueries({
          queryKey: inboxQuery().queryKey,
        });
      } else if (result.error === "not_signed_in") {
        await navigate({ to: "/" });
      }
    },
  });

  const clicked = explore.variables;
  const spotifyError =
    explore.data && !explore.data.ok && isSpotifyError(explore.data.error)
      ? explore.data.error
      : null;
  let message = null;
  if (clicked && explore.isError) message = explorationFailed(clicked.name);
  else if (clicked && explore.data) {
    message = explorationMessage(clicked.name, explore.data);
  }

  return (
    <Stack gap="sm">
      {spotifyError && !explore.isPending && SPOTIFY_ERRORS[spotifyError]}
      {message && !explore.isPending && (
        <Alert color={message.color}>
          <Group justify="space-between">
            <Text size="sm">{message.text}</Text>
            {message.toInbox && (
              <Anchor component={Link} to="/inbox" size="sm">
                Open Inbox
              </Anchor>
            )}
          </Group>
        </Alert>
      )}
      <SimpleGrid cols={{ base: 2, sm: 3 }}>
        {seeds.map(seed => {
          const exploring =
            explore.isPending && clicked?.spotifyId === seed.spotifyId;
          return (
            // One at a time keeps MusicBrainz at 1 request per second and spares Spotify's quota
            <UnstyledButton
              key={seed.spotifyId}
              disabled={explore.isPending}
              aria-busy={exploring}
              onClick={() => explore.mutate(seed)}
            >
              <Card
                withBorder
                padding="sm"
                h="100%"
                opacity={explore.isPending && !exploring ? 0.5 : 1}
              >
                <Stack align="center" gap="xs">
                  <Avatar
                    aria-hidden
                    src={seed.imageUrl}
                    name={seed.name}
                    alt=""
                    size="xl"
                    radius="sm"
                  />
                  <Text size="sm" ta="center">
                    {seed.name}
                  </Text>
                  {exploring && (
                    <Group gap={6}>
                      <Loader size="xs" />
                      <Text size="xs" c="dimmed">
                        Exploring…
                      </Text>
                    </Group>
                  )}
                </Stack>
              </Card>
            </UnstyledButton>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
