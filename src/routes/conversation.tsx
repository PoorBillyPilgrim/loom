import {
  Accordion,
  Button,
  Container,
  Group,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  VisuallyHidden,
} from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import {
  Link,
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { useState } from "react";
import type { StatRow } from "@/core/ask";
import type { ConversationMessage } from "@/core/conversation-message";
import { COULDNT_ANSWER } from "@/core/messages";
import { type Answer, askLoom } from "@/server/conversation";
import { getLoginState } from "@/server/session";
import { LogoutButton } from "@/ui/LogoutButton";
import { ThinkingDots } from "@/ui/ThinkingDots";

type Turn = { question: string; answer?: Answer };

const NO_ANSWER: Answer = { text: COULDNT_ANSWER, toolCalls: [] };

export const Route = createFileRoute("/conversation")({
  beforeLoad: async () => {
    const { loggedIn } = await getLoginState();
    if (!loggedIn) throw redirect({ to: "/" });
  },
  component: ConversationPage,
});

// The model remembers nothing between questions, so each one sends the whole Conversation
function toMessages(turns: Turn[]): ConversationMessage[] {
  return turns.flatMap(({ question, answer }) => [
    { role: "user" as const, content: question },
    ...(answer ? [{ role: "assistant" as const, content: answer.text }] : []),
  ]);
}

function ConversationPage() {
  const navigate = useNavigate();
  // Kept in memory only. Reloading or leaving the page starts a new Conversation
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");

  const answerLast = (answer: Answer) =>
    setTurns(current =>
      current.map((turn, index) =>
        index === current.length - 1 ? { ...turn, answer } : turn,
      ),
    );

  const send = useMutation({
    mutationFn: (messages: ConversationMessage[]) =>
      askLoom({
        data: {
          messages,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      }),
    onSuccess: async result => {
      if (result.ok) answerLast(result.value);
      else if (result.error === "not_signed_in") await navigate({ to: "/" });
      else answerLast(NO_ANSWER);
    },
    onError: () => answerLast(NO_ANSWER),
  });

  return (
    <Container size="sm" py="xl">
      <Stack gap="lg">
        <Group justify="space-between">
          <Title order={1}>Conversation</Title>
          <Group>
            <Button component={Link} to="/connections" variant="default">
              Connections
            </Button>
            <LogoutButton />
          </Group>
        </Group>
        {turns.length === 0 && (
          <Text c="dimmed">
            Ask about your listening, e.g. “Who have I listened to most this
            month?”
          </Text>
        )}
        {turns.map((turn, index) => (
          <Stack key={index} gap="xs">
            <Text fw={600}>{turn.question}</Text>
            {turn.answer ? (
              <>
                {turn.answer.notice && (
                  <Text size="sm" c="dimmed">
                    {turn.answer.notice}
                  </Text>
                )}
                <Text style={{ whiteSpace: "pre-wrap" }}>
                  {turn.answer.text}
                </Text>
                <ToolCalls toolCalls={turn.answer.toolCalls} />
              </>
            ) : (
              <ThinkingDots />
            )}
          </Stack>
        ))}
        {/* Always on the page, since screen readers skip a status that arrives already filled */}
        <VisuallyHidden role="status">
          {send.isPending ? "Thinking…" : ""}
        </VisuallyHidden>
        <form
          onSubmit={event => {
            event.preventDefault();
            const asked = question.trim();
            if (!asked || send.isPending) return;
            const next = [...turns, { question: asked }];
            setTurns(next);
            setQuestion("");
            send.mutate(toMessages(next));
          }}
        >
          <Group align="flex-end">
            <TextInput
              label="Ask Loom"
              placeholder="e.g. And the month before?"
              value={question}
              onChange={event => setQuestion(event.currentTarget.value)}
              disabled={send.isPending}
              autoComplete="off"
              style={{ flex: 1 }}
            />
            <Button type="submit" loading={send.isPending}>
              Send
            </Button>
          </Group>
        </form>
      </Stack>
    </Container>
  );
}

function ToolCalls({ toolCalls }: { toolCalls: Answer["toolCalls"] }) {
  if (toolCalls.length === 0) return null;

  return (
    <Accordion multiple variant="contained">
      {toolCalls.map((call, index) => (
        <Accordion.Item key={index} value={String(index)}>
          {/* A call with no rows, e.g. no stats yet, has nothing to expand */}
          <Accordion.Control disabled={call.rows.length === 0}>
            {call.label}
          </Accordion.Control>
          {call.rows.length > 0 && (
            <Accordion.Panel>
              <Rows rows={call.rows} />
            </Accordion.Panel>
          )}
        </Accordion.Item>
      ))}
    </Accordion>
  );
}

function Rows({ rows }: { rows: StatRow[] }) {
  // Albums and Tracks have an Artist, Artists don't
  const withArtist = rows.some(row => "artistName" in row);

  return (
    <Table striped tabularNums>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Name</Table.Th>
          {withArtist && <Table.Th>Artist</Table.Th>}
          <Table.Th ta="right">Listens</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.map((row, index) => (
          <Table.Tr key={index}>
            <Table.Td>{row.name}</Table.Td>
            {withArtist && (
              <Table.Td>{"artistName" in row ? row.artistName : ""}</Table.Td>
            )}
            <Table.Td ta="right">{row.listenCount}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}
