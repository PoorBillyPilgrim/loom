import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { type } from "arktype";
import { ask, type StatRow } from "@/core/ask";
import type { Result } from "@/core/errors";
import { toolCallLabel } from "@/core/tool-call-label";
import { asListener } from "@/server/as-listener";

// Tool calls go to the page in plain words, e.g. "Top Artists, last month (ListenBrainz)"
export type Answer = {
  answer: string;
  toolCalls: { label: string; rows: StatRow[] }[];
};

function isTimeZone(zone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

// Only the Listener's questions and Loom's answers. System and tool messages come from Loom alone
export const conversationInput = type({
  messages: type({
    "+": "delete",
    role: "'user' | 'assistant'",
    content: "string",
  }).array(),
  timeZone: type("string").narrow(
    (zone, ctx) => isTimeZone(zone) || ctx.mustBe("a time zone"),
  ),
});

export type ConversationInput = typeof conversationInput.infer;

/** Answers the Conversation for the Listener whose session the request carries */
export function answerAsListener(
  request: Request,
  { messages, timeZone }: ConversationInput,
): Promise<Result<Answer>> {
  return asListener(request, async ctx => {
    const { answer, toolCalls } = await ask(ctx, messages, timeZone);
    return {
      answer,
      toolCalls: toolCalls.map(call => ({
        label: toolCallLabel(call),
        rows: call.rows,
      })),
    };
  });
}

export const askLoom = createServerFn({ method: "POST" })
  .validator(conversationInput)
  .handler(({ data }) => answerAsListener(getRequest(), data));
