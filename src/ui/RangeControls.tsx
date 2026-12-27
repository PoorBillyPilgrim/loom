import { Group, SegmentedControl } from "@mantine/core";
import type { Range } from "@/core/range";
import { anchorOf, rangeLabel, rangeOf, spanOf, type Span } from "@/ui/range";

const SPANS: { label: string; value: Span }[] = [
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
  { label: "Year", value: "year" },
  { label: "All time", value: "all_time" },
];

export function RangeControls({
  range,
  onChange,
}: {
  range: Range;
  onChange: (range: Range) => void;
}) {
  const span = spanOf(range);
  const anchor = anchorOf(range);
  // All time greys out the Month pair
  const pair = span === "all_time" ? "month" : span;

  return (
    <Group>
      <SegmentedControl
        aria-label="Span"
        data={SPANS}
        value={span}
        onChange={next => onChange(rangeOf(next, anchor))}
      />
      <SegmentedControl
        aria-label="Range"
        data={[
          { label: rangeLabel(rangeOf(pair, "this")), value: "this" as const },
          { label: rangeLabel(rangeOf(pair, "last")), value: "last" as const },
        ]}
        value={anchor}
        disabled={span === "all_time"}
        onChange={next => onChange(rangeOf(span, next))}
      />
    </Group>
  );
}
