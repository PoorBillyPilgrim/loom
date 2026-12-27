import { describe, expect, it } from "vitest";
import type { ToolCall } from "@/core/ask-tools";
import { toolCallLabel } from "@/core/tool-call-label";

const ROW = { name: "Big Thief", listens: 3, mbid: null };

function call(
  name: string,
  args: unknown,
  {
    problem,
    empty,
    rows = [ROW],
  }: Pick<Partial<ToolCall>, "problem" | "empty" | "rows"> = {},
): ToolCall {
  return {
    name,
    arguments: args,
    rows,
    ...(problem && { problem }),
    ...(empty && { empty }),
  };
}

describe("A tool call in plain words", () => {
  it.each([
    ["top_artists", "Top Artists, last 30 days"],
    ["top_albums", "Top Albums, last 30 days"],
    ["top_tracks", "Top Tracks, last 30 days"],
  ])("names what %s looks up", (name, label) => {
    expect(toolCallLabel(call(name, { range: "last_30_days" }))).toBe(label);
  });

  it.each([
    ["this_week", "Top Artists, this week so far"],
    ["last_7_days", "Top Artists, last 7 days"],
    ["this_month", "Top Artists, this month so far"],
    ["last_30_days", "Top Artists, last 30 days"],
    ["this_year", "Top Artists, this year so far"],
    ["last_365_days", "Top Artists, last 365 days"],
    ["all_time", "Top Artists, all time"],
  ])("names the %s Range the way the Listening page does", (range, label) => {
    expect(toolCallLabel(call("top_artists", { range }))).toBe(label);
  });

  it("says when the Range has no Listens", () => {
    expect(
      toolCallLabel(
        call(
          "top_albums",
          { range: "this_week" },
          { rows: [], empty: "no_listens" },
        ),
      ),
    ).toBe("Top Albums, this week so far: no Listens");
  });

  it("says when the Range's Listens have no album names", () => {
    expect(
      toolCallLabel(
        call(
          "top_albums",
          { range: "this_week" },
          { rows: [], empty: "no_album_names" },
        ),
      ),
    ).toBe("Top Albums, this week so far: no album names");
  });

  it("shows the raw name of a tool that doesn't exist, and that the call failed", () => {
    expect(
      toolCallLabel(
        call(
          "top_genres",
          { range: "this_month" },
          { problem: "unknown_tool" },
        ),
      ),
    ).toBe("top_genres: call failed");
  });

  it.each([
    [
      "a ListenBrainz range the page doesn't offer",
      "top_artists",
      { range: "quarter" },
    ],
    ["a tool Loom doesn't know", "top_genres", { range: "this_month" }],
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
    expect(
      toolCallLabel(
        call("top_tracks", args, { problem: "invalid_arguments", rows: [] }),
      ),
    ).toBe("top_tracks: call failed");
  });
});
