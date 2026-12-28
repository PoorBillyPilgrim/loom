import {
  runToolCall,
  type ToolCall,
  type ToolRow,
  TOOL_DEFINITIONS,
} from "@/core/ask-tools";
import { listenBrainzCredentials } from "@/core/connections";
import type { ChatMessage } from "@/core/chat-message";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { COULDNT_ANSWER, MESSAGES, messageFor } from "@/core/messages";
import { chat, type OllamaMessage, type Usage } from "@/ollama/client";

export type { ChatMessage, ToolCall, ToolRow };

export type AskResult = {
  answer: string;
  toolCalls: ToolCall[];
  thinking: string[];
  usage: Usage & { requests: number };
};

const MAX_ROUNDS = 5;
// The model gets one chance to fix an unknown tool or invalid arguments
const MAX_FAILED_CALLS = 1;

/** Answers the Listener's Chat from their Top Lists, with a local model in Ollama */
export async function ask(
  ctx: LoomContext,
  messages: ChatMessage[],
  timeZone: string,
  // e.g. to show reasoning while it's written. request counts Ollama requests in the Chat, from 1
  { onThinking }: { onThinking?: (text: string, request: number) => void } = {},
): Promise<AskResult> {
  const result: AskResult = {
    answer: "",
    toolCalls: [],
    thinking: [],
    usage: { requests: 0, promptTokens: 0, outputTokens: 0, outputSeconds: 0 },
  };

  // Loom fetches the Listener's Listens through ListenBrainz
  if (!(await listenBrainzCredentials(ctx))) {
    return { ...result, answer: MESSAGES.listenbrainz_not_connected };
  }

  const ollamaMessages: OllamaMessage[] = [
    { role: "system", content: systemPrompt(ctx.now, timeZone) },
    ...messages,
  ];
  let rounds = 0;
  let failedCalls = 0;

  try {
    for (;;) {
      const request = result.usage.requests + 1;
      const { message, usage } = await chat(ctx.env, {
        messages: ollamaMessages,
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

      ollamaMessages.push(message);
      for (const call of message.tool_calls) {
        const { toolCall, content } = await runToolCall(ctx, timeZone, call);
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
        ollamaMessages.push({
          role: "tool",
          tool_name: toolCall.name,
          content,
        });
      }
    }
  } catch (error) {
    const message =
      error instanceof LoomError ? messageFor(error.code) : undefined;
    if (message) return { ...result, answer: message };
    throw error;
  }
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
    "Counts, ranks and Listens come only from what your tools return. Each tool takes one of the Listening page's Ranges, counted in the Listener's time zone.",
    "Always look up the Listener's listening with a tool before answering. Never ask them what they listened to.",
    "If a tool says there are no Listens in a Range, say so.",
    'You may describe Artists, Albums and genres from what you know about music, e.g. "these lean toward indie rock". Keep that in its own sentences, e.g. "From what I know about these artists…", and never mix it into a count or a Top List.',
    "Never recommend music, not even one Artist, Album or Track. If asked for recommendations, say suggestions from a Chat are coming, and point the Listener to the Explore page.",
    "Format answers in Markdown: short paragraphs, lists, bold and tables. No headings, links or images.",
  ].join("\n");
}
