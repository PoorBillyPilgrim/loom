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

type Reply = {
  message: { content: string; thinking?: string; tool_calls?: unknown[] };
};

/** A reply as Ollama streams it: reasoning and answer a word at a time, tool calls whole, then the counts */
export function streamed(reply: object): string[] {
  const { message, ...rest } = reply as Reply & Record<string, unknown>;
  const line = (piece: object) =>
    JSON.stringify({
      model: rest.model,
      created_at: rest.created_at,
      message: { role: "assistant", content: "", ...piece },
      done: false,
    });
  const words = (text = "") => text.match(/\s*\S+/g) ?? [];

  return [
    ...words(message.thinking).map(thinking => line({ thinking })),
    ...(message.tool_calls ? [line({ tool_calls: message.tool_calls })] : []),
    ...words(message.content).map(content => line({ content })),
    JSON.stringify({
      ...rest,
      message: { role: "assistant", content: "" },
      done: true,
    }),
  ];
}

/** Raw lines, and how the stream ends after them */
export type RawStream = {
  lines: string[];
  // "dropped": the connection fails after the lines. "no final newline": the last line has no \n
  end?: "dropped" | "no final newline";
};

/**
 * Ollama answers each request with the next entry, in order, and keeps what it was sent.
 * A reply is streamed only when the request asks for it, as Ollama does. Raw lines are always streamed.
 */
export function ollamaStreams(entries: (object | string[] | RawStream)[]) {
  const requests: OllamaRequest[] = [];
  network.use(
    http.post(OLLAMA_CHAT_URL, async ({ request }) => {
      const body = (await request.json()) as OllamaRequest;
      requests.push(body);
      const entry = entries[requests.length - 1];
      if (!entry) {
        return HttpResponse.json(
          { error: "the test has no reply for this request" },
          { status: 400 },
        );
      }
      const raw = rawStream(entry);
      if (body.stream !== true) {
        return raw
          ? HttpResponse.json(
              { error: "the test expected a streamed request" },
              { status: 400 },
            )
          : HttpResponse.json(entry);
      }
      return new HttpResponse(ndjson(raw ?? { lines: streamed(entry) }), {
        headers: { "Content-Type": "application/x-ndjson" },
      });
    }),
  );
  return requests;
}

function rawStream(entry: object | string[] | RawStream): RawStream | null {
  if (Array.isArray(entry)) return { lines: entry as string[] };
  if ("lines" in entry) return entry;
  return null;
}

// Each line is sent in two chunks, so a line split across reads must still parse
function ndjson({ lines, end }: RawStream) {
  const encoder = new TextEncoder();
  const text = lines.join("\n") + (end === "no final newline" ? "" : "\n");
  const pieces = text
    .split(/(?<=\n)/)
    .flatMap(line => [
      line.slice(0, Math.ceil(line.length / 2)),
      line.slice(Math.ceil(line.length / 2)),
    ]);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece));
      if (end === "dropped") controller.error(new Error("connection reset"));
      else controller.close();
    },
  });
}
