import { describe, expect, it } from "vitest";
import { parseQuestions } from "../../scripts/ask/questions";

describe("parseQuestions", () => {
  it("gives one question per line, in order", () => {
    expect(
      parseQuestions(
        "Who did I listen to most this month?\nWhat were my top Albums this year?\nWhich Tracks did I play most this week?",
      ),
    ).toEqual([
      "Who did I listen to most this month?",
      "What were my top Albums this year?",
      "Which Tracks did I play most this week?",
    ]);
  });

  it("trims each question, including Windows line endings", () => {
    expect(
      parseQuestions(
        "  Who did I listen to most?\t\r\nWhat about this year?  \n",
      ),
    ).toEqual(["Who did I listen to most?", "What about this year?"]);
  });

  it("drops blank and whitespace-only lines", () => {
    expect(
      parseQuestions("\nFirst question\n\n   \n\t\nSecond question\n\n"),
    ).toEqual(["First question", "Second question"]);
  });

  it("drops comment lines, even indented ones", () => {
    expect(
      parseQuestions(
        "# Artists\nFirst question\n  # Albums, for later\nSecond question",
      ),
    ).toEqual(["First question", "Second question"]);
  });

  it("keeps a # that isn't at the start of the line", () => {
    expect(parseQuestions("Who was my #1 Artist this year?")).toEqual([
      "Who was my #1 Artist this year?",
    ]);
  });

  it("gives no questions for an empty file", () => {
    expect(parseQuestions("")).toEqual([]);
    expect(parseQuestions("# Only a comment\n\n")).toEqual([]);
  });
});
