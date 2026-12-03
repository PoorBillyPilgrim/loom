import { defineConfig } from "vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import { LOCAL_STATE_DIR } from "./local-state";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    cloudflare({
      viteEnvironment: { name: "ssr" },
      persistState: { path: LOCAL_STATE_DIR },
    }),
    tanstackStart(),
    viteReact(),
  ],
});
