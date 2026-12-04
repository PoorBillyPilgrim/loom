import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import { getPlatformProxy } from "wrangler";
import { ask, type AskResult } from "@/core/ask";
import { listenBrainzCredentials } from "@/core/connections";
import type { LoomContext } from "@/core/context";
import { MESSAGES } from "@/core/messages";
import { getDb } from "@/db/client";
import { listeners } from "@/db/schema";
import { LOCAL_STATE_PATH } from "../../local-state";
import { parseQuestions } from "./questions";

const QUESTIONS_FILE = path.join(import.meta.dirname, "questions.txt");
const RECORDINGS_DIR = path.join(import.meta.dirname, "../../recordings");

/** Stops the run with a plain message, not a stack trace */
class Stop extends Error {}

async function main() {
  const { values: flags } = parseArgs({
    options: {
      model: { type: "string" },
      think: { type: "boolean" },
      question: { type: "string" },
      record: { type: "string" },
    },
  });

  // One question per recording, so its numbered replies don't mix with another's
  if (flags.record !== undefined && flags.question === undefined) {
    throw new Stop("--record needs --question, so it records one question.");
  }
  // The scenario name becomes a folder that's emptied first
  if (flags.record !== undefined && !/^[a-z0-9-]+$/.test(flags.record)) {
    throw new Stop(
      "Name the recording with lowercase letters, digits and dashes, e.g. one-tool-call.",
    );
  }

  const proxy = await getPlatformProxy<Env>({
    persist: { path: LOCAL_STATE_PATH },
  });
  try {
    const env: Env = {
      ...proxy.env,
      OLLAMA_MODEL: flags.model ?? proxy.env.OLLAMA_MODEL,
      OLLAMA_THINK: flags.think ? "true" : proxy.env.OLLAMA_THINK,
    };
    const listenerId = await findOwner(env);
    const context = (): LoomContext => ({
      db: getDb(env),
      env,
      listenerId,
      now: new Date(),
    });
    if (!(await listenBrainzCredentials(context()))) {
      throw new Stop(MESSAGES.listenbrainz_not_connected);
    }

    if (flags.record !== undefined) await recordOllama(env, flags.record);

    const questions =
      flags.question !== undefined
        ? [flags.question]
        : parseQuestions(await readFile(QUESTIONS_FILE, "utf8"));
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    // Recordings stay whole replies, so reasoning only shows live when not recording
    const live = flags.think === true && flags.record === undefined;

    console.log(`Asking ${env.OLLAMA_MODEL}. One moment...`);
    for (const question of questions) {
      console.log(`\n> ${question}\n`);
      const result = await ask(
        context(),
        [{ role: "user", content: question }],
        timeZone,
        live ? { onThinking: showThinking() } : {},
      );
      print(result, env.OLLAMA_MODEL, { thinkingShown: live });
    }
  } finally {
    await proxy.dispose();
  }
}

/** The Owner is the Listener whose email is OWNER_EMAIL */
async function findOwner(env: Env): Promise<string> {
  const email = env.OWNER_EMAIL;
  if (!email) {
    throw new Stop(
      "Set OWNER_EMAIL in .dev.vars to the email you sign in to Loom with.",
    );
  }
  const [owner] = await getDb(env)
    .select({ id: listeners.id })
    .from(listeners)
    .where(eq(listeners.email, email));
  if (!owner) {
    throw new Stop(
      `No Listener has the email ${email}. Sign in to Loom with it once, with npm run dev.`,
    );
  }
  return owner.id;
}

// Saves only Ollama's replies, never what was sent, so no token or header is kept
async function recordOllama(env: Env, scenario: string) {
  const dir = path.join(RECORDINGS_DIR, scenario);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  const chatUrl = `${env.OLLAMA_BASE_URL}/api/chat`;
  const realFetch = globalThis.fetch;
  let count = 0;
  globalThis.fetch = async (input, init) => {
    const response = await realFetch(input, init);
    const url = input instanceof Request ? input.url : String(input);
    if (url === chatUrl && response.ok) {
      count += 1;
      const reply = await response.clone().json<unknown>();
      await writeFile(
        path.join(dir, `${count}.json`),
        `${JSON.stringify(reply, null, 2)}\n`,
      );
    }
    return response;
  };
}

/** Writes reasoning as the model writes it, under one label per reply */
function showThinking() {
  let shown = 0;
  return (text: string, request: number) => {
    if (request !== shown) {
      process.stdout.write(`${shown ? "\n\n" : ""}  [thinking]\n    `);
      shown = request;
    }
    process.stdout.write(text.replaceAll("\n", "\n    "));
  };
}

function print(
  result: AskResult,
  model: string,
  { thinkingShown }: { thinkingShown: boolean },
) {
  if (thinkingShown && result.thinking.length > 0) console.log("\n");
  if (!thinkingShown) {
    for (const thinking of result.thinking) {
      console.log(`  [thinking]\n${indent(thinking, "    ")}\n`);
    }
  }
  for (const call of result.toolCalls) {
    const problem = call.problem ? ` (${call.problem})` : "";
    console.log(
      `  ${call.name} ${JSON.stringify(call.arguments)}: ${call.rows.length} rows${problem}`,
    );
    for (const row of call.rows) {
      const artist = "artistName" in row ? ` by ${row.artistName}` : "";
      console.log(`    ${row.listenCount}  ${row.name}${artist}`);
    }
  }
  console.log(`\n${result.answer}\n`);

  const { requests, promptTokens, outputTokens, outputSeconds } = result.usage;
  // Ollama may leave out eval_duration
  const speed =
    outputSeconds > 0
      ? `${(outputTokens / outputSeconds).toFixed(1)} tokens/s`
      : "speed unknown";
  console.log(
    `${model} · ${requests} requests · ${promptTokens} prompt tokens · ${outputTokens} output tokens · ${speed}`,
  );
}

function indent(text: string, prefix: string) {
  return text
    .split("\n")
    .map(line => prefix + line)
    .join("\n");
}

main().catch((error: unknown) => {
  console.error(error instanceof Stop ? error.message : error);
  process.exitCode = 1;
});
