import { Card, Container, Group, Stack, Title } from "@mantine/core";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { getLoginState } from "@/server/session";
import { LogoutButton } from "@/ui/LogoutButton";

export const Route = createFileRoute("/upload")({
  beforeLoad: async () => {
    const { isOwner } = await getLoginState();
    if (!isOwner) throw redirect({ to: "/" });
  },
  component: UploadPage,
});

function UploadPage() {
  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={1}>Upload</Title>
          <LogoutButton />
        </Group>
        <Card withBorder>
          <Title order={2} size="h3">
            Streaming History
          </Title>
        </Card>
      </Stack>
    </Container>
  );
}
