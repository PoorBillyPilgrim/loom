/** The questions in a questions file, one per line. Lines starting with # are comments */
export function parseQuestions(text: string): string[] {
  return text
    .split("\n")
    .map(line => line.trim())
    .filter(line => line !== "" && !line.startsWith("#"));
}
