import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { type } from "arktype";
import type { ToolRow } from "@/core/ask";
import { chatMessage } from "@/core/chat-message";
import { TimeZone } from "@/core/time-zone";
import { answerAsListener } from "@/server/answer-as-listener";

// Tool calls go to the page in plain words, e.g. "Top Artists, last 30 days"
export type Answer = {
  text: string;
  toolCalls: { label: string; rows: ToolRow[] }[];
  // e.g. "Couldn't fetch new Listens. ListenBrainz is busy. Try again in a minute."
  notice?: string;
};

// Only the Listener's questions and Loom's answers. System and tool messages come from Loom alone
export const chatInput = type({
  messages: chatMessage.onUndeclaredKey("delete").array(),
  timeZone: TimeZone,
});

export type ChatInput = typeof chatInput.infer;

// The page imports this file, so the handler's server-only code stays in answer-as-listener.ts
export const askLoom = createServerFn({ method: "POST" })
  .validator(chatInput)
  .handler(({ data }) => answerAsListener(getRequest(), data));
