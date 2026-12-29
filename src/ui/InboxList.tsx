import { Badge, Button, Card, Group, Stack, Text } from "@mantine/core";
import type { InboxItem, InboxReason } from "@/core/inbox";

const SOURCE_NAMES: Record<InboxReason["source"], string> = {
  listenbrainz: "ListenBrainz",
};

/** Recommendations in the order given, each with its Reasons and a way to Keep or Dismiss it */
export function InboxList({
  items,
  onKeep,
  onDismiss,
}: {
  items: InboxItem[];
  onKeep: (item: InboxItem) => void;
  onDismiss: (item: InboxItem) => void;
}) {
  if (items.length === 0) {
    return (
      <Text c="dimmed">
        Your Inbox is empty. Explore from a Seed to fill it.
      </Text>
    );
  }

  return (
    <Stack component="ul" gap="sm" p={0} m={0} style={{ listStyle: "none" }}>
      {items.map(item => (
        <Card
          component="li"
          key={item.mbid}
          aria-label={item.name}
          withBorder
          padding="sm"
        >
          <Group justify="space-between" align="flex-start">
            <Text fw={500}>{item.name}</Text>
            {item.spotifyId === null && (
              <Badge color="gray" variant="light">
                Not on Spotify
              </Badge>
            )}
          </Group>
          <Stack gap={2}>
            {item.reasons.map(reason => (
              <Text
                key={`${reason.source} ${reason.seedMbid}`}
                size="sm"
                c="dimmed"
              >
                {SOURCE_NAMES[reason.source]}: similar to {reason.seedName}
              </Text>
            ))}
          </Stack>
          <Group gap="xs" mt="xs">
            <Button size="xs" onClick={() => onKeep(item)}>
              Keep
            </Button>
            <Button size="xs" variant="subtle" onClick={() => onDismiss(item)}>
              Dismiss
            </Button>
          </Group>
        </Card>
      ))}
    </Stack>
  );
}
