import {
  runToolCall,
  type StatRow,
  type ToolCall,
  TOOL_DEFINITIONS,
} from "@/core/ask-tools";
import { listenBrainzCredentials } from "@/core/connections";
import type { ConversationMessage } from "@/core/conversation-message";
import type { LoomContext } from "@/core/context";
import { LoomError, type LoomErrorCode } from "@/core/errors";
import { COULDNT_ANSWER, MESSAGES } from "@/core/messages";
import { chat, type OllamaMessage, type Usage } from "@/ollama/client";

export type { ConversationMessage, StatRow, ToolCall };

export type AskResult = {
  answer: string;
  toolCalls: ToolCall[];
  thinking: string[];
  usage: Usage & { requests: number };
};

const MAX_ROUNDS = 5;
// The model gets one chance to fix an unknown tool or invalid arguments
const MAX_FAILED_CALLS = 1;

/** Answers the Listener's Conversation from their ListenBrainz stats, with a local model in Ollama */
export async function ask(
  ctx: LoomContext,
  messages: ConversationMessage[],
  timeZone: string,
  // e.g. to show reasoning while it's written. request counts Ollama requests in the Conversation, from 1
  { onThinking }: { onThinking?: (text: string, request: number) => void } = {},
): Promise<AskResult> {
  const result: AskResult = {
    answer: "",
    toolCalls: [],
    thinking: [],
    usage: { requests: 0, promptTokens: 0, outputTokens: 0, outputSeconds: 0 },
  };

  const credentials = await listenBrainzCredentials(ctx);
  if (!credentials) {
    return { ...result, answer: MESSAGES.listenbrainz_not_connected };
  }

  const conversation: OllamaMessage[] = [
    { role: "system", content: systemPrompt(ctx.now, timeZone) },
    ...messages,
  ];
  let rounds = 0;
  let failedCalls = 0;

  try {
    for (;;) {
      const request = result.usage.requests + 1;
      const { message, usage } = await chat(ctx.env, {
        messages: conversation,
        tools: TOOL_DEFINITIONS,
        onThinking: onThinking && (text => onThinking(text, request)),
      });
      result.usage.requests += 1;
      result.usage.promptTokens += usage.promptTokens;
      result.usage.outputTokens += usage.outputTokens;
      result.usage.outputSeconds += usage.outputSeconds;
      if (message.thinking) result.thinking.push(message.thinking);

      if (!message.tool_calls?.length) {
        return { ...result, answer: message.content };
      }
      if (rounds === MAX_ROUNDS) return { ...result, answer: COULDNT_ANSWER };
      rounds += 1;

      conversation.push(message);
      for (const call of message.tool_calls) {
        const { toolCall, content } = await runToolCall(credentials, call);
        result.toolCalls.push(toolCall);
        if (
          toolCall.problem === "unknown_tool" ||
          toolCall.problem === "invalid_arguments"
        ) {
          failedCalls += 1;
          if (failedCalls > MAX_FAILED_CALLS) {
            return { ...result, answer: COULDNT_ANSWER };
          }
        }
        conversation.push({ role: "tool", tool_name: toolCall.name, content });
      }
    }
  } catch (error) {
    const message =
      error instanceof LoomError ? plainMessage(error.code) : undefined;
    if (message) return { ...result, answer: message };
    throw error;
  }
}

function plainMessage(code: LoomErrorCode): string | undefined {
  return (MESSAGES as Partial<Record<LoomErrorCode, string>>)[code];
}

function systemPrompt(now: Date, timeZone: string) {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  const weekday = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "long",
  }).format(now);

  return [
    "You are Loom. You answer a Listener's questions about their own listening.",
    `Today is ${weekday} ${date}. The Listener's time zone is ${timeZone}.`,
    "Answer only from what your tools return. Each tool takes one of ListenBrainz's named ranges, which ListenBrainz computes itself.",
    "If a tool says ListenBrainz hasn't computed stats yet, say so, and that recent or imported Listens can take a while to show up.",
  ].join("\n");
}
