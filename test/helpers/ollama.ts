import { http, HttpResponse } from "msw";
import { network } from "../network";

// The default OLLAMA_BASE_URL in wrangler.jsonc
export const OLLAMA_CHAT_URL = "http://127.0.0.1:11434/api/chat";

export type OllamaRequest = {
  model: string;
  messages: { role: string; content: string; [key: string]: unknown }[];
  tools: {
    type: string;
    function: { name: string; description: string; parameters: object };
  }[];
  think: unknown;
  stream: unknown;
  options: { num_ctx?: unknown };
};

/** Ollama answers each request with the next reply, in order, and keeps what it was sent */
export function ollamaReplies(replies: object[]) {
  const requests: OllamaRequest[] = [];
  network.use(
    http.post(OLLAMA_CHAT_URL, async ({ request }) => {
      requests.push((await request.json()) as OllamaRequest);
      const reply = replies[requests.length - 1];
      return reply
        ? HttpResponse.json(reply)
        : HttpResponse.json(
            { error: "the test has no reply for this request" },
            { status: 400 },
          );
    }),
  );
  return requests;
}

export function ollamaRespondsWith(response: () => Response) {
  const requests: OllamaRequest[] = [];
  network.use(
    http.post(OLLAMA_CHAT_URL, async ({ request }) => {
      requests.push((await request.json()) as OllamaRequest);
      return response();
    }),
  );
  return requests;
}
