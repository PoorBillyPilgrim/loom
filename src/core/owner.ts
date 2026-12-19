import { eq } from "drizzle-orm";
import type { LoomContext } from "@/core/context";
import type { Db } from "@/db/client";
import { listeners } from "@/db/schema";

/** The Owner is the Listener whose email is OWNER_EMAIL. Some things, e.g. Streaming History, are only for the Owner */
export async function ownerListenerId(
  db: Db,
  env: Env,
): Promise<string | null> {
  const email = env.OWNER_EMAIL;
  if (!email) return null;
  const [owner] = await db
    .select({ id: listeners.id })
    .from(listeners)
    .where(eq(listeners.email, email));
  return owner?.id ?? null;
}

export async function isOwner(ctx: LoomContext): Promise<boolean> {
  return (await ownerListenerId(ctx.db, ctx.env)) === ctx.listenerId;
}
