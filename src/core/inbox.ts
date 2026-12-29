import { and, desc, eq, type SQL } from "drizzle-orm";
import type { LoomContext } from "@/core/context";
import { reasons, recommendations } from "@/db/schema";

export type InboxReason = {
  source: "listenbrainz";
  seedMbid: string;
  seedName: string;
  addedAt: Date;
};

export type InboxItem = {
  mbid: string;
  name: string;
  spotifyId: string | null;
  // Newest first
  reasons: InboxReason[];
};

/** The Listener's untriaged Recommendations, most Reasons first, then the most recently suggested */
export function inbox(ctx: LoomContext): Promise<InboxItem[]> {
  return listRecommendations(ctx, eq(recommendations.triage, "untriaged"));
}

/** The Listener's Recommendations that match, ranked as the Inbox ranks them */
export async function listRecommendations(
  ctx: LoomContext,
  matching: SQL | undefined,
): Promise<InboxItem[]> {
  const rows = await ctx.db
    .select({
      mbid: recommendations.mbid,
      name: recommendations.name,
      spotifyId: recommendations.spotifyId,
      source: reasons.source,
      seedMbid: reasons.seedMbid,
      seedName: reasons.seedName,
      addedAt: reasons.addedAt,
    })
    .from(recommendations)
    .innerJoin(reasons, eq(reasons.recommendationId, recommendations.id))
    .where(and(eq(recommendations.listenerId, ctx.listenerId), matching))
    .orderBy(desc(reasons.addedAt));

  const items = new Map<string, InboxItem>();
  for (const { mbid, name, spotifyId, ...reason } of rows) {
    const item = items.get(mbid) ?? { mbid, name, spotifyId, reasons: [] };
    item.reasons.push(reason);
    items.set(mbid, item);
  }
  return [...items.values()].sort(
    (a, b) =>
      b.reasons.length - a.reasons.length ||
      b.reasons[0].addedAt.getTime() - a.reasons[0].addedAt.getTime() ||
      a.name.localeCompare(b.name),
  );
}
