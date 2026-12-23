import { type } from "arktype";
import { SpotifyTimeRange } from "@/core/time-range";

// An old bookmark or hand-edited URL shouldn't break Explore, e.g. time_range=all_time
const TimeRangeOrDefault = type("unknown").pipe((value): SpotifyTimeRange =>
  SpotifyTimeRange.allows(value) ? value : "short_term",
);

export const ExploreSearch = type({
  "spotify?": "string",
  "q?": "string",
  time_range: TimeRangeOrDefault.default("short_term"),
});

// A blank search shows top artists, same as no search
export function isSearching(q: string | undefined): boolean {
  return Boolean(q?.trim());
}

// Searches ignore the time range, so keep it out of the URL
export function hideTimeRangeWhileSearching<
  T extends { q?: string; time_range?: unknown },
>(search: T): T {
  if (!isSearching(search.q)) return search;
  const rest = { ...search };
  delete rest.time_range;
  return rest;
}

export const TIME_RANGE_OPTIONS: { value: SpotifyTimeRange; label: string }[] =
  [
    { value: "short_term", label: "Last Month" },
    { value: "medium_term", label: "Last 6 Months" },
    { value: "long_term", label: "Last Year" },
  ];

export function emptySeedsMessage(
  q: string | undefined,
  timeRange: SpotifyTimeRange,
): string {
  if (isSearching(q)) return `No artists found for “${q?.trim()}”.`;

  const label = TIME_RANGE_OPTIONS.find(
    option => option.value === timeRange,
  )?.label;
  const noTopArtists = `Spotify has no top artists for you from the ${label?.toLowerCase()}.`;
  // Last Year is Spotify's longest range, so there's nothing longer to suggest
  return timeRange === "long_term"
    ? `${noTopArtists} Search for an artist instead.`
    : `${noTopArtists} Try a longer time range, or search for an artist.`;
}
