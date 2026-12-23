import { and, count, eq, max } from "drizzle-orm";
import type { LoomContext } from "@/core/context";
import { connections, plays } from "@/db/schema";

export type ListeningSummary = {
  listens: number;
  newestListenAt: Date | null;
  fetchedAt: Date | null;
  listenBrainzLinked: boolean;
};

/** What the Listening page shows before fetching */
export async function listeningSummary(
  ctx: LoomContext,
): Promise<ListeningSummary> {
  const [listens] = await ctx.db
    .select({ count: count(), newest: max(plays.listenedAt) })
    .from(plays)
    .where(and(eq(plays.listenerId, ctx.listenerId), eq(plays.kind, "listen")));
  const [connection] = await ctx.db
    .select({
      fetchedAt: connections.listensFetchedAt,
      tokenEnc: connections.accessTokenEnc,
    })
    .from(connections)
    .where(
      and(
        eq(connections.listenerId, ctx.listenerId),
        eq(connections.kind, "listenbrainz"),
      ),
    );

  return {
    listens: listens.count,
    newestListenAt: listens.newest,
    fetchedAt: connection?.fetchedAt ?? null,
    // Fetching needs the token, so a Connection without one isn't linked
    listenBrainzLinked: Boolean(connection?.tokenEnc),
  };
}
