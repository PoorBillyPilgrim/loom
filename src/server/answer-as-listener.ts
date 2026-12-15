import { ask } from "@/core/ask";
import type { Result } from "@/core/errors";
import { toolCallLabel } from "@/core/tool-call-label";
import { asListener } from "@/server/as-listener";
import type { Answer, ConversationInput } from "@/server/conversation";

/** Answers the Conversation for the Listener whose session the request carries */
export function answerAsListener(
  request: Request,
  { messages, timeZone }: ConversationInput,
): Promise<Result<Answer>> {
  return asListener(request, async ctx => {
    const { answer, toolCalls } = await ask(ctx, messages, timeZone);
    return {
      text: answer,
      toolCalls: toolCalls.map(call => ({
        label: toolCallLabel(call),
        rows: call.rows,
      })),
    };
  });
}
