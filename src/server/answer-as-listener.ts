import { ask } from "@/core/ask";
import type { LoomContext } from "@/core/context";
import { LoomError, type Result } from "@/core/errors";
import { fetchNewListens } from "@/core/fetch-listens";
import { messageFor } from "@/core/messages";
import { toolCallLabel } from "@/core/tool-call-label";
import { asListener } from "@/server/as-listener";
import type { Answer, ConversationInput } from "@/server/conversation";

// The Listener is waiting on the answer, so fetch at most about 2,000 Listens first
const FIRST_ANSWER_PAGES = 2;
const PARTIAL_NOTICE =
  "Loom fetched only some of your new Listens. The Listening page fetches the rest.";

/** Fetches new Listens, or says why it couldn't. The question is answered either way */
async function fetchNotice(ctx: LoomContext): Promise<string | undefined> {
  try {
    const fetched = await fetchNewListens(ctx, {
      maxPages: FIRST_ANSWER_PAGES,
    });
    return fetched.status === "partial" ? PARTIAL_NOTICE : undefined;
  } catch (error) {
    // The Listener only sees the notice, so the dev server log says why
    if (!(error instanceof LoomError)) {
      console.error("Couldn't fetch new Listens", error);
      return "Couldn't fetch new Listens.";
    }
    const reason = messageFor(error.code);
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
