import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { currentListener } from "@/auth/session";
import { isOwner } from "@/core/owner";
import { getDb } from "@/db/client";

export const getLoginState = createServerFn({ method: "GET" }).handler(
  async () => {
    const db = getDb(env);
    const now = new Date();
    const listener = await currentListener(getRequest(), db, now);
    if (!listener) return { loggedIn: false, isOwner: false };
    return {
      loggedIn: true,
      isOwner: await isOwner({ db, env, listenerId: listener.id, now }),
    };
  },
);
