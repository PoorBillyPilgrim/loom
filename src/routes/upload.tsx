import {
  Alert,
  Anchor,
  Button,
  Card,
  Container,
  FileInput,
  Group,
  Progress,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  Link,
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LoomErrorCode } from "@/core/errors";
import type { MatchProgress } from "@/core/match-streaming-history";
import { MESSAGES } from "@/core/messages";
import type { StreamingHistoryImport } from "@/core/streaming-history";
import { matchProgressQuery } from "@/queries/match";
import { runMatchStep } from "@/server/match";
import { getLoginState } from "@/server/session";
import { uploadStreamingHistory } from "@/server/upload";
import { LogoutButton } from "@/ui/LogoutButton";

// Where Spotify takes requests for Extended streaming history
const SPOTIFY_PRIVACY_URL = "https://www.spotify.com/account/privacy/";

const UPLOAD_FAILED = (
  <Alert color="red">Uploading Streaming History failed. Try again.</Alert>
);

const LINK_LISTENBRAINZ = (
  <Alert color="yellow">
    <Anchor component={Link} to="/connections">
      Link ListenBrainz
    </Anchor>{" "}
    on the Connections page to match your Plays to MusicBrainz.
  </Alert>
);

const MATCH_ERRORS: Partial<Record<LoomErrorCode, ReactNode>> = {
  listenbrainz_rate_limited: (
    <Alert color="red">{MESSAGES.listenbrainz_rate_limited}</Alert>
  ),
  listenbrainz_unavailable: (
    <Alert color="red">{MESSAGES.listenbrainz_unavailable}</Alert>
  ),
  listenbrainz_token_invalid: (
    <Alert color="yellow">
      ListenBrainz no longer accepts your token.{" "}
      <Anchor component={Link} to="/connections">
        Link it again
      </Anchor>{" "}
      on the Connections page.
    </Alert>
  ),
  listenbrainz_not_connected: LINK_LISTENBRAINZ,
};

const PROGRESS_FAILED = (
  <Alert color="red">Loom couldn't load matching progress. Try again.</Alert>
);

const MATCH_FAILED = (
  <Alert color="red">Matching to MusicBrainz failed. Try again.</Alert>
);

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
        <StreamingHistorySection />
      </Stack>
    </Container>
  );
}

function StreamingHistorySection() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [files, setFiles] = useState<File[]>([]);
  const matching = useMatching(queryClient);
  const upload = useMutation({
    mutationFn: (chosen: File[]) => {
      const form = new FormData();
      for (const file of chosen) form.append("files", file);
      return uploadStreamingHistory({ data: form });
    },
    onSuccess: async result => {
      if (!result.ok) {
        if (result.error === "not_signed_in" || result.error === "not_owner") {
          await navigate({ to: "/" });
        }
        return;
      }
      if (!result.value.ok) return;
      setFiles([]);
      // Matching starts on its own after an upload, when there's something to match
      const progress = await queryClient.query({
        ...matchProgressQuery(),
        staleTime: 0,
      });
      if (progress.ok && progress.value.listenBrainzLinked) {
        if (progress.value.pending > 0) void matching.run();
      }
    },
  });

  let message: ReactNode = null;
  if (upload.isError) message = UPLOAD_FAILED;
  else if (upload.data) {
    message = upload.data.ok ? importMessage(upload.data.value) : UPLOAD_FAILED;
  }

  return (
    <Card withBorder>
      <Stack gap="sm">
        <Title order={2} size="h3">
          Streaming History
        </Title>
        <Text size="sm" c="dimmed">
          Upload the <code>Streaming_History_Audio</code> files from your
          Spotify Extended streaming history. Uploading the same files again
          adds nothing.
        </Text>
        {message}
        <form
          onSubmit={event => {
            event.preventDefault();
            upload.mutate(files);
          }}
        >
          <Group align="flex-end">
            <FileInput
              label="Streaming History files"
              placeholder="Choose .json files"
              multiple
              clearable
              accept="application/json,.json"
              value={files}
              onChange={setFiles}
              style={{ flex: 1 }}
            />
            <Button
              type="submit"
              loading={upload.isPending}
              disabled={files.length === 0}
            >
              Upload
            </Button>
          </Group>
        </form>
        <MatchStatus matching={matching} />
      </Stack>
    </Card>
  );
}

type Matching = ReturnType<typeof useMatching>;

/** Runs matching steps until nothing is pending, an error, or the page closes */
function useMatching(queryClient: QueryClient) {
  const navigate = useNavigate();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<LoomErrorCode | "failed" | null>(null);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  async function run() {
    setRunning(true);
    setError(null);
    try {
      while (!closed.current) {
        const result = await runMatchStep();
        if (!result.ok) {
          if (
            result.error === "not_signed_in" ||
            result.error === "not_owner"
          ) {
            await navigate({ to: "/" });
          }
          setError(result.error);
          return;
        }
        queryClient.setQueryData(matchProgressQuery().queryKey, result);
        if (result.value.pending === 0) return;
      }
    } catch {
      setError("failed");
    } finally {
      setRunning(false);
    }
  }

  return { run, running, error };
}

function MatchStatus({ matching }: { matching: Matching }) {
  const { data: result, isError } = useQuery(matchProgressQuery());
  if (isError || (result && !result.ok)) return PROGRESS_FAILED;
  if (!result || result.value.plays === 0) return null;
  const progress = result.value;

  let message: ReactNode = null;
  if (matching.error === "failed") message = MATCH_FAILED;
  else if (matching.error) {
    message = MATCH_ERRORS[matching.error] ?? MATCH_FAILED;
  }
  if (!progress.listenBrainzLinked) return LINK_LISTENBRAINZ;

  return (
    <Stack gap="xs">
      {message}
      {matching.running ? (
        <MatchRunning progress={progress} />
      ) : progress.pending > 0 ? (
        <Group justify="space-between">
          <Text size="sm">
            {count(progress.pending, "Play")} not yet matched to MusicBrainz.
          </Text>
          <Button variant="default" onClick={() => void matching.run()}>
            Match
          </Button>
        </Group>
      ) : (
        <Text size="sm">
          {count(progress.matched, "Play")} matched to MusicBrainz,{" "}
          {progress.notFound.toLocaleString()} not found.
        </Text>
      )}
    </Stack>
  );
}

function MatchRunning({ progress }: { progress: MatchProgress }) {
  const lookedUp = progress.plays - progress.pending;
  return (
    <Stack gap={4}>
      <Text size="sm">
        Matching to MusicBrainz. Matched {progress.matched.toLocaleString()} of{" "}
        {count(progress.plays, "Play")}.
      </Text>
      <Progress value={(lookedUp / progress.plays) * 100} animated />
    </Stack>
  );
}

function importMessage(result: StreamingHistoryImport): ReactNode {
  if (!result.ok) {
    return result.reason === "basic_history" ? (
      <Alert color="yellow">
        <strong>{result.file}</strong> is Spotify's basic listening history.
        Request Extended streaming history from{" "}
        <Anchor href={SPOTIFY_PRIVACY_URL} target="_blank" rel="noreferrer">
          your Spotify privacy settings
        </Anchor>
        . Nothing was uploaded.
      </Alert>
    ) : (
      <Alert color="yellow">
        <strong>{result.file}</strong> isn't Streaming History. Nothing was
        uploaded.
      </Alert>
    );
  }

  if (!result.first || !result.last) {
    return <Alert color="yellow">These files have no music to import.</Alert>;
  }

  return (
    <Alert color="green">
      Added {count(result.listensAdded, "Listen")} and{" "}
      {count(result.skipsAdded, "Skip")} from {formatDate(result.first)} to{" "}
      {formatDate(result.last)}. {count(result.alreadyInLoom, "Play")}{" "}
      {result.alreadyInLoom === 1 ? "was" : "were"} already in Loom.
    </Alert>
  );
}

function count(n: number, noun: string) {
  return `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;
}

function formatDate(date: Date) {
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
