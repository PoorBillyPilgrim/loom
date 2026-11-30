import { and, eq } from "drizzle-orm";
import { encryptToken } from "@/auth/crypto";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { connections } from "@/db/schema";
import { validateToken } from "@/listenbrainz/client";

export async function connectListenBrainz(
  ctx: LoomContext,
  pastedToken: string,
): Promise<{ username: string }> {
  const token = pastedToken.trim();
  if (!token) throw new LoomError("listenbrainz_token_invalid");

  const account = await validateToken(token);
  if (!account) throw new LoomError("listenbrainz_token_invalid");
  const { username } = account;

  // One ListenBrainz account can belong to only one Listener
  const [owner] = await ctx.db
    .select({ listenerId: connections.listenerId })
    .from(connections)
    .where(
      and(
        eq(connections.kind, "listenbrainz"),
        eq(connections.externalAccountId, username),
      ),
    );
  if (owner && owner.listenerId !== ctx.listenerId) {
    throw new LoomError("listenbrainz_account_taken");
  }

  // Later fetches use the username, e.g. /1/user/{username}/listens
  const connectionColumns = {
    externalAccountId: username,
    accessTokenEnc: await encryptToken(token, ctx.env.TOKEN_ENCRYPTION_KEY),
  };
  await ctx.db
    .insert(connections)
    .values({
      id: crypto.randomUUID(),
      listenerId: ctx.listenerId,
      kind: "listenbrainz",
      linkedAt: ctx.now,
      ...connectionColumns,
    })
    .onConflictDoUpdate({
      target: [connections.listenerId, connections.kind],
      set: connectionColumns,
    });

  return { username };
}

export async function listenBrainzConnection(
  ctx: LoomContext,
): Promise<{ username: string } | null> {
  const [connection] = await ctx.db
    .select({ username: connections.externalAccountId })
    .from(connections)
    .where(
      and(
        eq(connections.listenerId, ctx.listenerId),
        eq(connections.kind, "listenbrainz"),
      ),
    );
  return connection ?? null;
}
