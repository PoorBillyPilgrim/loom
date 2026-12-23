import { and, eq } from "drizzle-orm";
import { decryptToken, encryptToken } from "@/auth/crypto";
import type { LoomContext } from "@/core/context";
import { LoomError } from "@/core/errors";
import { connections } from "@/db/schema";
import {
  type ListenBrainzCredentials,
  validateToken,
} from "@/listenbrainz/client";

/** Filters to the Listener's ListenBrainz Connection */
export function listenBrainzOf(ctx: LoomContext) {
  return and(
    eq(connections.listenerId, ctx.listenerId),
    eq(connections.kind, "listenbrainz"),
  );
}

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

/** The username and token Loom fetches the Listener's ListenBrainz data with */
export async function listenBrainzCredentials(
  ctx: LoomContext,
): Promise<ListenBrainzCredentials | null> {
  const [connection] = await ctx.db
    .select({
      username: connections.externalAccountId,
      tokenEnc: connections.accessTokenEnc,
    })
    .from(connections)
    .where(listenBrainzOf(ctx));
  if (!connection?.tokenEnc) return null;
  return {
    username: connection.username,
    token: await decryptToken(
      connection.tokenEnc,
      ctx.env.TOKEN_ENCRYPTION_KEY,
    ),
  };
}

export async function listenBrainzConnection(
  ctx: LoomContext,
): Promise<{ username: string } | null> {
  const [connection] = await ctx.db
    .select({ username: connections.externalAccountId })
    .from(connections)
    .where(listenBrainzOf(ctx));
  return connection ?? null;
}
