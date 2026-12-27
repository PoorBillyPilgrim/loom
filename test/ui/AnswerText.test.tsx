import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AnswerText } from "@/ui/AnswerText";

/** The rendered answer alone, without the styles MantineProvider adds to the page */
function renderAnswer(text: string) {
  const { container } = render(
    <MantineProvider>
      <div className="answer">
        <AnswerText text={text} />
      </div>
    </MantineProvider>,
  );
  const answer = container.querySelector(".answer");
  if (!answer) throw new Error("The answer didn't render");
  return answer;
}

const textsOf = (elements: Iterable<Element>) =>
  [...elements].map(element => element.textContent);

describe("AnswerText", () => {
  it("renders bold, italic and inline code", () => {
    const answer = renderAnswer("**Geese** and *Radiohead* via `top_artists`");

    expect(textsOf(answer.querySelectorAll("strong"))).toEqual(["Geese"]);
    expect(textsOf(answer.querySelectorAll("em"))).toEqual(["Radiohead"]);
    expect(textsOf(answer.querySelectorAll("code"))).toEqual(["top_artists"]);
  });

  it("renders numbered and bulleted lists", () => {
    renderAnswer("Your top 3:\n1. JW Francis\n2. Geese\n3. Radiohead");

    expect(textsOf(screen.queryAllByRole("listitem"))).toEqual([
      "JW Francis",
      "Geese",
      "Radiohead",
    ]);
    expect(screen.getByText("Your top 3:")).toBeTruthy();
  });

  it("renders bullets written with asterisks", () => {
    renderAnswer("*   **Sons of Kemet**: like Geese\n*   **Big Thief**");

    expect(textsOf(screen.queryAllByRole("listitem"))).toEqual([
      "Sons of Kemet: like Geese",
      "Big Thief",
    ]);
  });

  it("keeps a single line break", () => {
    const answer = renderAnswer("Big Thief\nRadiohead");

    expect(answer.querySelectorAll("br")).toHaveLength(1);
  });

  it("renders a table like the tool-call tables", () => {
    const answer = renderAnswer(
      "| Artist | Listens |\n|---|---|\n| Geese | 40 |",
    );

    expect(
      [...answer.querySelectorAll("tr")].map(row =>
        textsOf(row.querySelectorAll("th, td")),
      ),
    ).toEqual([
      ["Artist", "Listens"],
      ["Geese", "40"],
    ]);
    expect(
      answer.querySelector("table")?.classList.contains("mantine-Table-table"),
    ).toBe(true);
  });

  it("shows a heading as a bold paragraph", () => {
    renderAnswer("## Top Artists\nGeese");

    expect(screen.queryAllByRole("heading")).toEqual([]);
    expect(screen.queryByText("Top Artists")?.tagName).toBe("P");
  });

  it("shows a link as its text, with nowhere to go", () => {
    const answer = renderAnswer(
      "[Geese on Bandcamp](https://geese.bandcamp.com)",
    );

    expect(screen.queryAllByRole("link")).toEqual([]);
    expect(answer.textContent).toBe("Geese on Bandcamp");
    expect(answer.innerHTML).not.toContain("bandcamp.com");
  });

  it("drops images", () => {
    const answer = renderAnswer("![cover](https://example.com/cover.jpg)");

    expect(answer.querySelector("img")).toBeNull();
    expect(answer.textContent).toBe("");
  });

  // A model's answer must never run as code on the page
  it("shows raw HTML as text", () => {
    const answer = renderAnswer("<script>alert(1)</script> <b>hi</b>");

    expect(answer.querySelector("script")).toBeNull();
    expect(answer.querySelector("b")).toBeNull();
    expect(answer.textContent).toContain("<b>hi</b>");
  });
});
