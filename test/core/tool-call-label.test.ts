import { describe, expect, it } from "vitest";
import type { ToolCall } from "@/core/ask-tools";
import { toolCallLabel } from "@/core/tool-call-label";

function call(
  name: string,
  args: unknown,
  problem?: ToolCall["problem"],
): ToolCall {
  return { name, arguments: args, rows: [], ...(problem && { problem }) };
}

describe("A tool call in plain words", () => {
  it.each([
    ["top_artists", "Top Artists, last month (ListenBrainz)"],
    ["top_albums", "Top Albums, last month (ListenBrainz)"],
    ["top_tracks", "Top Tracks, last month (ListenBrainz)"],
  ])("names what %s looks up", (name, label) => {
    expect(toolCallLabel(call(name, { range: "month" }))).toBe(label);
  });

  it.each([
    ["this_week", "Top Artists, this week (ListenBrainz)"],
    ["this_month", "Top Artists, this month (ListenBrainz)"],
    ["this_year", "Top Artists, this year (ListenBrainz)"],
    ["week", "Top Artists, last week (ListenBrainz)"],
    ["month", "Top Artists, last month (ListenBrainz)"],
    ["quarter", "Top Artists, last quarter (ListenBrainz)"],
    ["year", "Top Artists, last year (ListenBrainz)"],
    ["half_yearly", "Top Artists, last 6 months (ListenBrainz)"],
    ["all_time", "Top Artists, all time (ListenBrainz)"],
  ])("reads the %s range the way ListenBrainz computes it", (range, label) => {
    expect(toolCallLabel(call("top_artists", { range }))).toBe(label);
  });

  it("says when ListenBrainz has no stats yet for the range", () => {
    expect(
      toolCallLabel(call("top_albums", { range: "this_week" }, "no_stats_yet")),
    ).toBe("Top Albums, this week (ListenBrainz): no stats yet");
  });

  it("shows the raw name of a tool that doesn't exist, and that the call failed", () => {
    expect(
      toolCallLabel(call("top_genres", { range: "month" }, "unknown_tool")),
    ).toBe("top_genres: call failed");
  });

  it.each([
    ["a range Loom doesn't know", "top_artists", { range: "decade" }],
    ["a tool Loom doesn't know", "top_genres", { range: "month" }],
  ])(
    "says the call failed for %s, even without a problem on it",
    (_, name, args) => {
      expect(toolCallLabel(call(name, args))).toBe(`${name}: call failed`);
    },
  );

  it.each([
    ["an unknown range", { range: "last_decade" }],
    ["no range", {}],
    ["arguments that aren't JSON", "{range: month"],
  ])("shows the raw tool name and that the call failed, for %s", (_, args) => {
    expect(toolCallLabel(call("top_tracks", args, "invalid_arguments"))).toBe(
      "top_tracks: call failed",
    );
  });
});
