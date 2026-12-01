import { parseArguments, TOOL_DEFINITIONS, TOOLS } from "@/core/ask-tools";
import type { StatRow } from "@/core/ask-tools";
import { listenBrainzCredentials } from "@/core/connections";
import type { LoomContext } from "@/core/context";
import { LoomError, type LoomErrorCode } from "@/core/errors";
import { MESSAGES } from "@/core/messages";
import { chat, type OllamaMessage, type Usage } from "@/ollama/client";

export type { StatRow };

export type ConversationMessage = {
  role: "user" | "assistant";
  content: string;
};

export type ToolCall = {
  name: string;
  arguments: unknown;
  rows: StatRow[];
  problem?: "no_stats_yet" | "unknown_tool" | "invalid_arguments";
};

export type AskResult = {
  answer: string;
  toolCalls: ToolCall[];
  usage: Usage & { requests: number };
};

/** Answers the Listener's Conversation from their ListenBrainz stats, with a local model in Ollama */
export async function ask(
  ctx: LoomContext,
  messages: ConversationMessage[],
  timeZone: string,
): Promise<AskResult> {
  const result: AskResult = {
    answer: "",
    toolCalls: [],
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

  try {
    for (;;) {
      const { message, usage } = await chat(ctx.env, {
        messages: conversation,
        tools: TOOL_DEFINITIONS,
      });
      result.usage.requests += 1;
      result.usage.promptTokens += usage.promptTokens;
      result.usage.outputTokens += usage.outputTokens;
      result.usage.outputSeconds += usage.outputSeconds;

      if (!message.tool_calls?.length) {
        return { ...result, answer: message.content };
      }

      conversation.push(message);
      for (const call of message.tool_calls) {
        const { name } = call.function;
        const args = parseArguments(call.function.arguments);
        const rows = (await TOOLS[name].run(credentials, args)) ?? [];
        result.toolCalls.push({ name, arguments: args, rows });
        conversation.push({
          role: "tool",
          tool_name: name,
          content: JSON.stringify(rows),
        });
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
    "If a tool says there are no stats yet, say so plainly.",
  ].join("\n");
}
