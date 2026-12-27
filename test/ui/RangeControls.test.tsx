import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Range } from "@/core/range";
import { RangeControls } from "@/ui/RangeControls";

function renderControls(range: Range) {
  const onChange = vi.fn<(range: Range) => void>();
  render(
    <MantineProvider>
      <RangeControls range={range} onChange={onChange} />
    </MantineProvider>,
  );
  return { onChange };
}

const span = () => within(screen.getByRole("radiogroup", { name: "Span" }));
const anchor = () => within(screen.getByRole("radiogroup", { name: "Range" }));

const radios = (group: ReturnType<typeof span>) =>
  group.getAllByRole<HTMLInputElement>("radio");

const labels = (group: ReturnType<typeof span>) =>
  radios(group).map(radio => radio.labels?.[0]?.textContent);

const checked = (group: ReturnType<typeof span>) =>
  radios(group)
    .filter(radio => radio.checked)
    .map(radio => radio.labels?.[0]?.textContent);

describe("RangeControls", () => {
  it.each([
    ["this_week", "Week", "This week"],
    ["last_7_days", "Week", "Last 7 days"],
    ["this_month", "Month", "This month"],
    ["last_30_days", "Month", "Last 30 days"],
    ["this_year", "Year", "This year"],
    ["last_365_days", "Year", "Last 365 days"],
  ] as const)("shows %s as %s and %s", (range, spanLabel, anchorLabel) => {
    renderControls(range);

    expect(checked(span())).toEqual([spanLabel]);
    expect(checked(anchor())).toEqual([anchorLabel]);
  });

  it("offers the Span's pair on the second control", () => {
    renderControls("this_year");

    expect(labels(span())).toEqual(["Week", "Month", "Year", "All time"]);
    expect(labels(anchor())).toEqual(["This year", "Last 365 days"]);
  });

  it("keeps the anchor when the Span changes", async () => {
    const { onChange } = renderControls("this_week");

    await userEvent.click(span().getByRole("radio", { name: "Year" }));

    expect(onChange).toHaveBeenCalledWith("this_year");
  });

  it("keeps the Span when the anchor changes", async () => {
    const { onChange } = renderControls("last_30_days");

    await userEvent.click(anchor().getByRole("radio", { name: "This month" }));

    expect(onChange).toHaveBeenCalledWith("this_month");
  });

  it("greys out the second control on Last 30 days for all time", () => {
    renderControls("all_time");

    expect(checked(span())).toEqual(["All time"]);
    expect(checked(anchor())).toEqual(["Last 30 days"]);
    expect(labels(anchor())).toEqual(["This month", "Last 30 days"]);
    for (const radio of anchor().getAllByRole("radio")) {
      expect(radio).toHaveProperty("disabled", true);
    }
    for (const radio of span().getAllByRole("radio")) {
      expect(radio).toHaveProperty("disabled", false);
    }
  });

  it("picks Last when leaving all time", async () => {
    const { onChange } = renderControls("all_time");

    await userEvent.click(span().getByRole("radio", { name: "Week" }));

    expect(onChange).toHaveBeenCalledWith("last_7_days");
  });
});
