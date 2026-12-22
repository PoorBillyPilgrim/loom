import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { type } from "arktype";
import type { StatRow } from "@/core/ask";
import { conversationMessage } from "@/core/conversation-message";
import { answerAsListener } from "@/server/answer-as-listener";

// Tool calls go to the page in plain words, e.g. "Top Artists, last month (ListenBrainz)"
export type Answer = {
  text: string;
  toolCalls: { label: string; rows: StatRow[] }[];
  // e.g. "Couldn't fetch new Listens. ListenBrainz is busy. Try again in a minute."
  notice?: string;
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
  messages: conversationMessage.onUndeclaredKey("delete").array(),
  timeZone: type("string").narrow(
    (zone, ctx) => isTimeZone(zone) || ctx.mustBe("a time zone"),
  ),
});

export type ConversationInput = typeof conversationInput.infer;

// The page imports this file, so the handler's server-only code stays in answer-as-listener.ts
export const askLoom = createServerFn({ method: "POST" })
  .validator(conversationInput)
  .handler(({ data }) => answerAsListener(getRequest(), data));
