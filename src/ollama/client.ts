import { LoomError } from "@/core/errors";

export type OllamaToolCall = {
  function: { name: string; arguments: unknown };
};

export type AssistantMessage = {
  role: "assistant";
  content: string;
  thinking?: string;
  tool_calls?: OllamaToolCall[];
};

export type OllamaMessage =
  | { role: "system" | "user"; content: string }
  | AssistantMessage
  | { role: "tool"; tool_name: string; content: string };

export type OllamaTool = {
  type: "function";
  function: { name: string; description: string; parameters: object };
};

export type Usage = {
  promptTokens: number;
  outputTokens: number;
  outputSeconds: number;
};

type ChatResponse = {
  message: AssistantMessage;
  prompt_eval_count?: number;
  eval_count?: number;
  // Nanoseconds
  eval_duration?: number;
};

type StreamLine = Partial<ChatResponse> & { done?: boolean; error?: string };

export async function chat(
  env: Env,
  request: {
    messages: OllamaMessage[];
    tools: OllamaTool[];
    onThinking?: (text: string) => void;
  },
): Promise<{ message: AssistantMessage; usage: Usage }> {
  let response: Response;
  try {
    response = await fetch(`${env.OLLAMA_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: env.OLLAMA_MODEL,
        messages: request.messages,
        tools: request.tools,
        think: env.OLLAMA_THINK === "true",
        stream: request.onThinking !== undefined,
        options: { num_ctx: Number(env.OLLAMA_NUM_CTX) },
      }),
    });
  } catch {
    throw new LoomError("ollama_unavailable");
  }

  if (response.status >= 500) throw new LoomError("ollama_unavailable");
  // e.g. 404 when the model isn't pulled. A setup mistake, not something to show the Listener
  if (!response.ok) {
    throw new Error(
      `Ollama answered ${response.status}: ${await response.text()}`,
    );
  }

  const body = request.onThinking
    ? await readStream(response, request.onThinking)
    : await response.json<ChatResponse>();
  return {
    message: body.message,
    usage: {
      promptTokens: body.prompt_eval_count ?? 0,
      outputTokens: body.eval_count ?? 0,
      outputSeconds: (body.eval_duration ?? 0) / 1e9,
    },
  };
}

/** Assembles a streamed reply, passing on each piece of reasoning as it arrives */
async function readStream(
  response: Response,
  onThinking: (text: string) => void,
): Promise<ChatResponse> {
  let content = "";
  let thinking = "";
  const toolCalls: OllamaToolCall[] = [];

  // One JSON object per line. The last has done: true and the counts
  const readLine = (line: string): ChatResponse | undefined => {
    if (!line.trim()) return;
    const part = JSON.parse(line) as StreamLine;
    // e.g. the model stopped mid-answer. A setup problem, like a 404
    if (part.error) throw new Error(`Ollama failed mid-answer: ${part.error}`);
    if (part.message?.thinking) {
      thinking += part.message.thinking;
      onThinking(part.message.thinking);
    }
    content += part.message?.content ?? "";
    toolCalls.push(...(part.message?.tool_calls ?? []));
    if (!part.done) return;
    return {
      ...part,
      message: {
        role: "assistant",
        content,
        ...(thinking && { thinking }),
        ...(toolCalls.length > 0 && { tool_calls: toolCalls }),
      },
    };
  };

  const reader = response.body?.getReader();
  if (!reader) throw new LoomError("ollama_unavailable");
  const decoder = new TextDecoder();
  let buffered = "";
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch {
      throw new LoomError("ollama_unavailable");
    }
    buffered += chunk.done
      ? decoder.decode()
      : decoder.decode(chunk.value, { stream: true });
    // A line can be split across reads, so the last piece waits for the rest
    const lines = buffered.split("\n");
    buffered = chunk.done ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      const reply = readLine(line);
      if (reply) return reply;
    }
    // Ollama stopped before the done line
    if (chunk.done) throw new LoomError("ollama_unavailable");
  }
}
