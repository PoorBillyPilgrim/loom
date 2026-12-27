import { Group, SegmentedControl } from "@mantine/core";
import type { Range } from "@/core/range";
import { rangeOf, sideOf, spanOf, type Side, type Span } from "@/ui/range";

const SPANS: { label: string; value: Span }[] = [
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
  { label: "Year", value: "year" },
  { label: "All time", value: "all_time" },
];

const SIDES: Record<Exclude<Span, "all_time">, Record<Side, string>> = {
  week: { this: "This week", last: "Last 7 days" },
  month: { this: "This month", last: "Last 30 days" },
  year: { this: "This year", last: "Last 365 days" },
};

export function RangeControls({
  range,
  onChange,
}: {
  range: Range;
  onChange: (range: Range) => void;
}) {
  const span = spanOf(range);
  const side = sideOf(range);
  // All time greys out the Month pair
  const sides = SIDES[span === "all_time" ? "month" : span];

  return (
    <Group>
      <SegmentedControl
        aria-label="Span"
        data={SPANS}
        value={span}
        onChange={next => onChange(rangeOf(next, side))}
      />
      <SegmentedControl
        aria-label="Range"
        data={[
          { label: sides.this, value: "this" as const },
          { label: sides.last, value: "last" as const },
        ]}
        value={side}
        disabled={span === "all_time"}
        onChange={next => onChange(rangeOf(span, next))}
      />
    </Group>
  );
}
