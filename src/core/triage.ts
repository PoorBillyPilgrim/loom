import { and, eq, isNotNull } from "drizzle-orm";
import type { LoomContext } from "@/core/context";
import {
  LoomError,
  isSpotifyError,
  type SpotifyErrorCode,
} from "@/core/errors";
import { listRecommendations, type InboxItem } from "@/core/inbox";
import { recommendations } from "@/db/schema";
import { followArtist } from "@/spotify/library";

/** Whether a Kept Artist reached Spotify. A null error means there's no Spotify message to show, e.g. Not on Spotify, or an answer Loom didn't expect */
export type Sending =
  { sent: true } | { sent: false; error: SpotifyErrorCode | null };

const NOT_SENT: Sending = { sent: false, error: null };

/** Keeps a Recommendation and follows the Artist on Spotify */
export async function keep(ctx: LoomContext, mbid: string): Promise<Sending> {
  // Only the first Keep of a double click finds it in the Inbox, so Spotify hears once
  const [kept] = await ctx.db
    .update(recommendations)
    .set({ triage: "kept" })
    .where(
      and(
        thisRecommendation(ctx, mbid),
        eq(recommendations.triage, "untriaged"),
      ),
    )
    .returning({ spotifyId: recommendations.spotifyId });
  if (!kept) {
    const { sentToSpotify } = await find(ctx, mbid);
    return sentToSpotify ? { sent: true } : NOT_SENT;
  }
  // Not on Spotify: the Keep is only recorded
  if (kept.spotifyId === null) return NOT_SENT;
  return send(ctx, mbid, kept.spotifyId);
}

/** Sends a Kept Artist that Spotify didn't get the first time */
export async function retrySending(
  ctx: LoomContext,
  mbid: string,
): Promise<Sending> {
  const { triage, spotifyId, sentToSpotify } = await find(ctx, mbid);
  if (sentToSpotify) return { sent: true };
  if (triage !== "kept" || spotifyId === null) return NOT_SENT;
  return send(ctx, mbid, spotifyId);
}

/** Kept Artists on Spotify that Spotify hasn't got yet */
export function notSentToSpotify(ctx: LoomContext): Promise<InboxItem[]> {
  return listRecommendations(
    ctx,
    and(
      eq(recommendations.triage, "kept"),
      isNotNull(recommendations.spotifyId),
      eq(recommendations.sentToSpotify, false),
    ),
  );
}

/** Takes a Recommendation out of the Inbox for good */
export async function dismiss(ctx: LoomContext, mbid: string): Promise<void> {
  await find(ctx, mbid);
  // Only from the Inbox. A Kept Artist stays Kept
  await ctx.db
    .update(recommendations)
    .set({ triage: "dismissed" })
    .where(
      and(
        thisRecommendation(ctx, mbid),
        eq(recommendations.triage, "untriaged"),
      ),
    );
}

function thisRecommendation(ctx: LoomContext, mbid: string) {
  return and(
    eq(recommendations.listenerId, ctx.listenerId),
    eq(recommendations.mbid, mbid),
  );
}

async function find(ctx: LoomContext, mbid: string) {
  const [found] = await ctx.db
    .select({
      triage: recommendations.triage,
      spotifyId: recommendations.spotifyId,
      sentToSpotify: recommendations.sentToSpotify,
    })
    .from(recommendations)
    .where(thisRecommendation(ctx, mbid));
  if (!found) throw new LoomError("recommendation_not_found");
  return found;
}

// A failed send leaves the Artist Kept, so the Listener's decision isn't lost
async function send(
  ctx: LoomContext,
  mbid: string,
  spotifyId: string,
): Promise<Sending> {
  try {
    await followArtist(ctx, spotifyId);
  } catch (error) {
    if (error instanceof LoomError && isSpotifyError(error.code)) {
      return { sent: false, error: error.code };
    }
    console.error("Spotify didn't follow a Kept Artist", error);
    return NOT_SENT;
  }
  await ctx.db
    .update(recommendations)
    .set({ sentToSpotify: true })
    .where(thisRecommendation(ctx, mbid));
  return { sent: true };
}
