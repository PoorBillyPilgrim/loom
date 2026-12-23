import { ask } from "@/core/ask";
import type { LoomContext } from "@/core/context";
import { LoomError, type LoomErrorCode, type Result } from "@/core/errors";
import { fetchNewListens } from "@/core/fetch-listens";
import { MESSAGES } from "@/core/messages";
import { toolCallLabel } from "@/core/tool-call-label";
import { asListener } from "@/server/as-listener";
import type { Answer, ConversationInput } from "@/server/conversation";

const FETCH_MESSAGES: Partial<Record<LoomErrorCode, string>> = MESSAGES;

/** Fetches new Listens, or says why it couldn't. The question is answered either way */
async function fetchNotice(ctx: LoomContext): Promise<string | undefined> {
  try {
    await fetchNewListens(ctx);
    return undefined;
  } catch (error) {
    // The Listener only sees the notice, so the dev server log says why
    if (!(error instanceof LoomError)) {
      console.error("Couldn't fetch new Listens", error);
      return "Couldn't fetch new Listens.";
    }
    const reason = FETCH_MESSAGES[error.code];
    return reason
      ? `Couldn't fetch new Listens. ${reason}`
      : "Couldn't fetch new Listens.";
  }
}

/** Answers the Conversation for the Listener whose session the request carries */
export function answerAsListener(
  request: Request,
  { messages, timeZone }: ConversationInput,
): Promise<Result<Answer>> {
  return asListener(request, async ctx => {
    // Only a Conversation's first question fetches, so later answers come quickly
    const notice = messages.length === 1 ? await fetchNotice(ctx) : undefined;
    const { answer, toolCalls } = await ask(ctx, messages, timeZone);
    return {
      text: answer,
      toolCalls: toolCalls.map(call => ({
        label: toolCallLabel(call),
        rows: call.rows,
      })),
      ...(notice && { notice }),
    };
  });
}
