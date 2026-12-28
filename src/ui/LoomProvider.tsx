import { MantineProvider } from "@mantine/core";
import type { ReactNode } from "react";
import { theme } from "@/ui/theme";

export function LoomProvider({ children }: { children: ReactNode }) {
  return (
    <MantineProvider theme={theme} forceColorScheme="dark">
      {children}
    </MantineProvider>
  );
}
