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

export async function chat(
  env: Env,
  request: { messages: OllamaMessage[]; tools: OllamaTool[] },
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
        stream: false,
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

  const body = await response.json<ChatResponse>();
  return {
    message: body.message,
    usage: {
      promptTokens: body.prompt_eval_count ?? 0,
      outputTokens: body.eval_count ?? 0,
      outputSeconds: (body.eval_duration ?? 0) / 1e9,
    },
  };
}
