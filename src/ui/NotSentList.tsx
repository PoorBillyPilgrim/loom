import { Button, Group, Stack, Text, Title } from "@mantine/core";
import type { ReactNode } from "react";
import type { InboxItem } from "@/core/inbox";

/** Kept Artists Spotify didn't get, each with a Retry, under Spotify's latest error */
export function NotSentList({
  items,
  notice,
  onRetry,
}: {
  items: InboxItem[];
  notice?: ReactNode;
  onRetry: (item: InboxItem) => void;
}) {
  if (items.length === 0) return null;

  return (
    <Stack component="section" gap="xs" aria-labelledby="not-sent">
      <Title order={2} size="h4" id="not-sent">
        Not sent to Spotify
      </Title>
      {notice}
      <Stack component="ul" gap="xs" p={0} m={0} style={{ listStyle: "none" }}>
        {items.map(item => (
          <Group component="li" key={item.mbid} aria-label={item.name}>
            <Text>{item.name}</Text>
            <Button size="xs" variant="light" onClick={() => onRetry(item)}>
              Retry
            </Button>
          </Group>
        ))}
      </Stack>
    </Stack>
  );
}
