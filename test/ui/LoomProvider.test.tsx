import { DEFAULT_THEME, NavLink } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoomProvider } from "@/ui/LoomProvider";

/** The theme's CSS variables, as Mantine writes them to the page: only those that differ from its defaults */
const injectedCss = () =>
  [...document.querySelectorAll("style[data-mantine-styles]")]
    .map(style => style.textContent)
    .join("\n");

const colorScheme = () =>
  document.documentElement.getAttribute("data-mantine-color-scheme");

function renderLoom() {
  render(
    <LoomProvider>
      <p>Loom</p>
    </LoomProvider>,
  );
}

// Node's own localStorage global is empty without --localstorage-file and hides happy-dom's
beforeEach(() => {
  vi.stubGlobal("localStorage", new Storage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LoomProvider", () => {
  // happy-dom reports that the OS prefers light
  it("renders Loom dark when the OS prefers light", () => {
    renderLoom();
    expect(colorScheme()).toBe("dark");
  });

  it("stays dark when a light color scheme was saved before", () => {
    localStorage.setItem("mantine-color-scheme-value", "light");
    renderLoom();
    expect(colorScheme()).toBe("dark");
  });

  it("uses Mantine's cyan as the primary color", () => {
    renderLoom();
    expect(injectedCss()).toContain(
      "--mantine-primary-color-filled: var(--mantine-color-cyan-filled)",
    );
  });

  // Guard: fails if anyone overrides the dark grays
  it("keeps Mantine's default dark grays", () => {
    renderLoom();
    expect(injectedCss()).not.toContain("--mantine-color-dark-");
  });

  it("sets body text in PT Sans, falling back to Mantine's system fonts", () => {
    renderLoom();
    expect(injectedCss()).toContain(
      `--mantine-font-family: 'PT Sans', ${DEFAULT_THEME.fontFamily}`,
    );
  });

  it("sets headings in PT Serif, falling back to Georgia", () => {
    renderLoom();
    expect(injectedCss()).toContain(
      "--mantine-font-family-headings: 'PT Serif', Georgia, serif",
    );
  });

  // Hover and selected highlights are both the link's own background, so one radius covers both
  it("rounds sidebar links' highlight, selected or not", () => {
    render(
      <LoomProvider>
        <NavLink href="/listening" label="Listening" active />
        <NavLink href="/explore" label="Explore" />
      </LoomProvider>,
    );
    for (const name of ["Listening", "Explore"]) {
      expect(screen.getByRole("link", { name }).style.borderRadius).toBe(
        "var(--mantine-radius-md)",
      );
    }
  });
});
