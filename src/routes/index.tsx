import { createFileRoute, redirect } from "@tanstack/react-router";
import { Alert, Button, Container, Stack, Text, Title } from "@mantine/core";
import { type } from "arktype";
import { getLoginState } from "@/server/session";

const SIGN_IN_MESSAGES: Record<string, { color: string; text: string }> = {
  expired: { color: "yellow", text: "That sign-in link expired. Try again." },
  "not-invited": {
    color: "yellow",
    text: "Loom is invite-only. Ask Tyler to invite your Google email.",
  },
  denied: { color: "gray", text: "Google sign-in was cancelled." },
  failed: { color: "red", text: "Google sign-in failed. Try again." },
};

export const Route = createFileRoute("/")({
  validateSearch: type({ "signin?": "string" }),
  beforeLoad: async () => {
    const { loggedIn } = await getLoginState();
    if (loggedIn) throw redirect({ to: "/listening" });
  },
  component: Home,
});

function Home() {
  const { signin } = Route.useSearch();
  const message = signin ? SIGN_IN_MESSAGES[signin] : undefined;

  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Title order={1}>Loom</Title>
        <Text c="dimmed">
          Music recommendations from beyond Spotify, kept in one Inbox.
        </Text>
        {message && <Alert color={message.color}>{message.text}</Alert>}
        <Button component="a" href="/auth/login" w="fit-content">
          Sign in with Google
        </Button>
      </Stack>
    </Container>
  );
}
