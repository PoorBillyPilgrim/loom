import { type } from "arktype";

// The page sends these, so this file must not import server-only code
export const chatMessage = type({
  role: "'user' | 'assistant'",
  content: "string",
});

export type ChatMessage = typeof chatMessage.infer;
