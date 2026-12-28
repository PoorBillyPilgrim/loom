import { Alert, Button, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";
import type { SpotifyErrorCode } from "@/core/errors";

/** What Explore shows when Spotify fails, for Seed candidates and Explorations alike */
export const SPOTIFY_ERRORS: Record<SpotifyErrorCode, ReactNode> = {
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
