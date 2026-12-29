import { Container, Stack, Title } from "@mantine/core";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { inboxQuery, notSentQuery } from "@/queries/inbox";
import { Inbox } from "@/ui/Inbox";

export const Route = createFileRoute("/_signedIn/inbox")({
  loader: async ({ context }) => {
    const [result] = await Promise.all([
      context.queryClient.query(inboxQuery()),
      context.queryClient.query(notSentQuery()),
    ]);
    if (!result.ok && result.error === "not_signed_in") {
      throw redirect({ to: "/" });
    }
  },
  component: InboxPage,
});

function InboxPage() {
  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Title order={1}>Inbox</Title>
        <Inbox />
      </Stack>
    </Container>
  );
}
