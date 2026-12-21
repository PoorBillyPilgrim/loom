import {
  Alert,
  Anchor,
  Button,
  Card,
  Container,
  FileInput,
  Group,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import type { StreamingHistoryImport } from "@/core/streaming-history";
import { getLoginState } from "@/server/session";
import { uploadStreamingHistory } from "@/server/upload";
import { LogoutButton } from "@/ui/LogoutButton";

// Where Spotify takes requests for Extended streaming history
const SPOTIFY_PRIVACY_URL = "https://www.spotify.com/account/privacy/";

const UPLOAD_FAILED = (
  <Alert color="red">Uploading Streaming History failed. Try again.</Alert>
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
  const [files, setFiles] = useState<File[]>([]);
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
      if (result.value.ok) setFiles([]);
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
      </Stack>
    </Card>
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
