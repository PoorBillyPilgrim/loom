import { ownerListenerId } from "@/core/owner";
import { getDb } from "@/db/client";

/** Stops a script with a plain message, not a stack trace */
export class Stop extends Error {}

export async function findOwner(env: Env): Promise<string> {
  if (!env.OWNER_EMAIL) {
    throw new Stop(
      "Set OWNER_EMAIL in .dev.vars to the email you sign in to Loom with.",
    );
  }
  const owner = await ownerListenerId(getDb(env), env);
  if (!owner) {
    throw new Stop(
      `No Listener has the email ${env.OWNER_EMAIL}. Sign in to Loom with it once, with npm run dev.`,
    );
  }
  return owner;
}
