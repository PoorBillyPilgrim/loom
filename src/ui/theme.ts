import { createTheme, DEFAULT_THEME, NavLink } from "@mantine/core";

export const theme = createTheme({
  primaryColor: "cyan",
  fontFamily: `'PT Sans', ${DEFAULT_THEME.fontFamily}`,
  headings: { fontFamily: "'PT Serif', Georgia, serif" },
  components: {
    NavLink: NavLink.extend({
      styles: { root: { borderRadius: "var(--mantine-radius-md)" } },
    }),
  },
});
