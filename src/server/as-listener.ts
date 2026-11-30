import { env } from "cloudflare:workers";
import { currentListener } from "@/auth/session";
import type { LoomContext } from "@/core/context";
import { toResult, type Result } from "@/core/errors";
import { getDb } from "@/db/client";

export async function asListener<T>(
  request: Request,
  run: (ctx: LoomContext) => Promise<T>,
): Promise<Result<T>> {
  const db = getDb(env);
  const now = new Date();
  const listener = await currentListener(request, db, now);
  if (!listener) return { ok: false, error: "not_signed_in" };
  return toResult(() => run({ db, env, listenerId: listener.id, now }));
}
