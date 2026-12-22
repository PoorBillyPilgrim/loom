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
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { LoomErrorCode } from "@/core/errors";
import type { MatchProgress } from "@/core/match-streaming-history";
import { MESSAGES } from "@/core/messages";
import type { StreamingHistoryImport } from "@/core/streaming-history";
import { matchProgressQuery } from "@/queries/match";
import { runMatchStep } from "@/server/match";
import { getLoginState } from "@/server/session";
import { uploadStreamingHistory } from "@/server/upload";
import { LogoutButton } from "@/ui/LogoutButton";
import {
  createMatchRunner,
  startMatchingAfterUpload,
  type MatchError,
} from "@/ui/matching";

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
      void startMatchingAfterUpload(
        () => queryClient.query({ ...matchProgressQuery(), staleTime: 0 }),
        matching.run,
      );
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
  const [error, setError] = useState<MatchError | null>(null);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  const runner = useRef<(() => Promise<void>) | null>(null);
  // One runner per page, so a click or upload while matching runs starts no second loop
  const run = useCallback(() => {
    runner.current ??= createMatchRunner({
      step: () => runMatchStep(),
      onProgress: result => {
        queryClient.setQueryData(matchProgressQuery().queryKey, result);
      },
      onError: async matchError => {
        if (matchError === "not_signed_in" || matchError === "not_owner") {
          await navigate({ to: "/" });
        }
        setError(matchError);
      },
      onRunningChange: isRunning => {
        setRunning(isRunning);
        if (isRunning) setError(null);
      },
      isClosed: () => closed.current,
    });
    return runner.current();
  }, [navigate, queryClient]);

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
