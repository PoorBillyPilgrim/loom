# Ollama API

How Ollama's API behaves where Loom depends on it. `ask()` sends a Listener's Conversation to a local model in Ollama, and the model calls Loom's ListenBrainz stats tools. See `src/ollama/client.ts` and `src/core/ask.ts`.

Written from Ollama's docs on 2026-11-30, before Loom had a real recording. Check it against real replies once they're recorded.

## Config

`wrangler.jsonc` `vars` sets the defaults. `.dev.vars` can override them locally.

- `OLLAMA_BASE_URL`: `http://127.0.0.1:11434`
- `OLLAMA_MODEL`: `qwen3.6:35b-a3b`
- `OLLAMA_NUM_CTX`: `32768`
- `OLLAMA_THINK`: `false`. `"true"` asks a thinking model for its reasoning (see Thinking).

## Why `/api/chat` and not `/v1`

Ollama also serves an OpenAI-compatible `/v1/chat/completions`. Loom uses the native `/api/chat` because:

- `think` turns a thinking model's reasoning on or off. Loom keeps it off, so replies are quicker.
- Tool call `arguments` are documented as an object. Loom still accepts a JSON string, since some models send one.
- `options.num_ctx` sets the context length on each request.
- Replies carry token counts and timings, so `npm run ask` can compare models.

This ties Loom to Ollama. If that changes, `src/ollama/client.ts` is the one module to rewrite.

## Request

`POST /api/chat`:

```json
{
  "model": "qwen3.6:35b-a3b",
  "messages": [
    { "role": "system", "content": "You are Loom. …" },
    { "role": "user", "content": "Who did I listen to most this month?" }
  ],
  "tools": [
    {
      "type": "function",
      "function": { "name": "top_artists", "description": "…", "parameters": { … } }
    }
  ],
  "think": false,
  "stream": false,
  "options": { "num_ctx": 32768 }
}
```

A tool result goes back as `{ "role": "tool", "tool_name": "top_artists", "content": "…" }`, after the assistant message that asked for it.

## Context length

Without `num_ctx`, Ollama picks the context length itself: `OLLAMA_CONTEXT_LENGTH` on the server, or a default that depends on VRAM (4k, 32k, or 256k at 48 GiB or more). Loom sends `num_ctx` on every request, so the server's setting doesn't matter.

## Thinking

With `think: true`, each reply's `message` has a `thinking` string next to `content`, including replies that call tools. Loom only asks for it when `OLLAMA_THINK` is `"true"`, e.g. with `npm run ask -- --think`.

- `ask()` keeps each reply's reasoning in `thinking`, in order, skipping empty ones.
- The next request resends the whole reply, reasoning included, as Ollama's tool-calling examples do.
- Reasoning counts in `eval_count`, so output tokens and time go up.
- A model that can't think should reject `think: true` with a 400. Not checked yet. If it's a 5xx instead, Loom shows its "can't reach Ollama" message.

## Streaming

With `stream: true`, `/api/chat` answers 200 `application/x-ndjson`: one JSON object per line, as the model writes. Checked live against `qwen3.6:35b-a3b` with Ollama on 2026-12-03:

- Each line is `{ model, created_at, message: { role, content, thinking? }, done: false }` with the next piece, often one word, e.g. `"thinking": " user"`.
- All the reasoning comes first, then the answer's `content` pieces.
- Tool calls come whole, in one line with empty `content`, after the reasoning.
- The last line has `done: true`, `done_reason`, the counts and durations, and an empty `message`.
- A model that isn't pulled is still a plain 404 JSON error before any line.
- Ollama's server code writes `{"error": "…"}` as a line if something fails mid-stream. Not seen live.

Loom streams only when something is listening for reasoning, i.e. `npm run ask -- --think`, and assembles the same reply it gets without streaming.

## Response

```json
{
  "model": "qwen3.6:35b-a3b",
  "message": {
    "role": "assistant",
    "content": "",
    "tool_calls": [
      {
        "function": {
          "name": "top_artists",
          "arguments": { "range": "this_month" }
        }
      }
    ]
  },
  "done_reason": "stop",
  "prompt_eval_count": 650,
  "eval_count": 21,
  "eval_duration": 500000000,
  "total_duration": 1000000000
}
```

- No `tool_calls` means `content` is the answer.
- `prompt_eval_count` and `eval_count` are prompt and output tokens. Durations are in nanoseconds.

## Errors

| Ollama answers                        | Loom                                                                                           |
| ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| No answer (not running), or a 5xx     | The Listener sees "Loom can't reach Ollama. Check that it's running."                          |
| 404 `{"error":"model '…' not found"}` | A setup mistake, e.g. the model isn't pulled. Loom throws, and `npm run ask` prints the error. |

## Recording fixtures

The Ollama fixtures in `test/fixtures/ollama/<scenario>/<n>.json` are replies in the order the test serves them. To record real ones:

```sh
npm run ask -- --record one-tool-call --question "Who did I listen to most this month?"
```

- Replies go to `recordings/<scenario>/<n>.json`, which is gitignored. They hold real listening data, and the repo is public.
- `--record` needs `--question`, and empties the scenario's folder first.
- Only Ollama's replies are saved, never the requests. The ListenBrainz stats fixtures stay hand-made, since tests rely on their edge cases.

Copy a reply into `test/fixtures/ollama/` only after reading it. Keep its shape, counts and answer text, and change only what you'd rather not publish and the tool calls the tests expect:

- `no-tool-call`: 1 reply, with no `tool_calls`.
- `one-tool-call`: 2 replies. The 1st calls `top_artists` with `{ "range": "this_month" }`. Most error-case tests edit a copy of it.
- `two-tool-calls`: 3 replies, one call each: `top_artists` with `this_month`, then with `all_time`. Split them if the model asked for both in one reply.
