import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HomeLink } from "@/ui/SidebarNav";
import { renderAt } from "../helpers/render";

describe("HomeLink", () => {
  it("sets Loom's name in the heading font", async () => {
    renderAt("/listening", <HomeLink />);
    const link = await screen.findByRole("link", { name: "Loom" });
    expect(link.style.fontFamily).toBe("var(--mantine-font-family-headings)");
  });
});
