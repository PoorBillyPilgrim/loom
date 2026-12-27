import {
  Alert,
  Card,
  Group,
  Loader,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { ClientOnly, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import type { Range } from "@/core/range";
import type { TopLists, TopRow } from "@/core/top-lists";
import { topListsQuery } from "@/queries/listening";
import {
  NO_ALBUM_NAMES_MESSAGE,
  noListensMessage,
  rangePhrase,
} from "@/ui/range";

export function TopListsSection({ range }: { range: Range }) {
  // Ranges need the browser's time zone, so Top Lists load there
  return (
    <ClientOnly fallback={<CenteredLoader />}>
      <TopListsForTimeZone range={range} />
    </ClientOnly>
  );
}

function CenteredLoader() {
  return (
    <Group justify="center" py="md">
      <Loader />
    </Group>
  );
}

function TopListsForTimeZone({ range }: { range: Range }) {
  const navigate = useNavigate();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const {
    data: result,
    isPending,
    isError,
  } = useQuery(topListsQuery(range, timeZone));
  const signedOut = result?.ok === false && result.error === "not_signed_in";
  useEffect(() => {
    if (signedOut) void navigate({ to: "/" });
  }, [signedOut, navigate]);

  if (isPending) return <CenteredLoader />;
  if (isError || !result.ok) {
    return (
      <Alert color="red">Loom couldn't load your Top Lists. Try again.</Alert>
    );
  }
  return <TopListCards lists={result.value} range={range} />;
}

function TopListCards({ lists, range }: { lists: TopLists; range: Range }) {
  const { artists, albums, tracks } = lists;
  // Listens without an album name still count for Artists and Tracks, so only Albums can be empty alone
  if (artists.length === 0) {
    return (
      <Card withBorder>
        <Text>{noListensMessage(range)}</Text>
      </Card>
    );
  }

  const phrase = rangePhrase(range);
  return (
    <>
      <TopListCard
        title={`Top Artists · ${phrase}`}
        heading="Artist"
        rows={artists}
      />
      <TopListCard
        title={`Top Albums · ${phrase}`}
        heading="Album"
        rows={albums}
        withArtist
        empty={NO_ALBUM_NAMES_MESSAGE}
      />
      <TopListCard
        title={`Top Tracks · ${phrase}`}
        heading="Track"
        rows={tracks}
        withArtist
      />
    </>
  );
}

function TopListCard({
  title,
  heading,
  rows,
  withArtist = false,
  empty,
}: {
  title: string;
  heading: string;
  rows: TopRow[];
  withArtist?: boolean;
  empty?: string;
}) {
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Title order={2} size="h3">
          {title}
        </Title>
        {rows.length === 0 ? (
          <Text size="sm" c="dimmed">
            {empty}
          </Text>
        ) : (
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>#</Table.Th>
                <Table.Th>{heading}</Table.Th>
                {withArtist && <Table.Th>Artist</Table.Th>}
                <Table.Th ta="right">Listens</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((row, index) => (
                <Table.Tr key={row.key}>
                  <Table.Td>{index + 1}</Table.Td>
                  <Table.Td>{row.name}</Table.Td>
                  {withArtist && <Table.Td>{row.artist}</Table.Td>}
                  <Table.Td ta="right">{row.listens.toLocaleString()}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Stack>
    </Card>
  );
}
