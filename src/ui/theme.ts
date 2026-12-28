import { createTheme, DEFAULT_THEME } from "@mantine/core";

export const theme = createTheme({
  primaryColor: "cyan",
  fontFamily: `'PT Sans', ${DEFAULT_THEME.fontFamily}`,
  headings: { fontFamily: "'PT Serif', Georgia, serif" },
});
