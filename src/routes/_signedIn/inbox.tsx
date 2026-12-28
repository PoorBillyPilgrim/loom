import { Alert, Container, Stack, Title } from "@mantine/core";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { inboxQuery } from "@/queries/inbox";
import { InboxList } from "@/ui/InboxList";

export const Route = createFileRoute("/_signedIn/inbox")({
  loader: async ({ context }) => {
    const result = await context.queryClient.query(inboxQuery());
    if (!result.ok && result.error === "not_signed_in") {
      throw redirect({ to: "/" });
    }
  },
  component: Inbox,
});

function Inbox() {
  const { data: result } = useSuspenseQuery(inboxQuery());

  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Title order={1}>Inbox</Title>
        {result.ok ? (
          <InboxList items={result.value} />
        ) : (
          <Alert color="red">Loading your Inbox failed. Try again.</Alert>
        )}
      </Stack>
    </Container>
  );
}
