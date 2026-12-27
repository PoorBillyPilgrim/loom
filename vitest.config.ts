import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig, type ViteUserConfig } from "vitest/config";

export default defineConfig(async (): Promise<ViteUserConfig> => {
  const migrations = await readD1Migrations(
    path.join(import.meta.dirname, "migrations"),
  );

  return {
    resolve: {
      tsconfigPaths: true,
      // Only TanStack Start's Vite plugin can load the real module, and tests don't run it
      alias: {
        "@tanstack/react-start/server": path.join(
          import.meta.dirname,
          "test/stubs/react-start-server.ts",
        ),
      },
    },
    test: {
      projects: [
        {
          extends: true,
          plugins: [
            cloudflareTest({
              main: "./test/worker.ts",
              // Tests reset and migrate D1, so they must never reach the real database,
              // even if a binding in wrangler.jsonc is marked remote
              remoteBindings: false,
              wrangler: { configPath: "./wrangler.jsonc" },
              miniflare: {
                bindings: {
                  GOOGLE_CLIENT_ID: "test-google-client-id",
                  GOOGLE_CLIENT_SECRET: "test-google-client-secret",
                  GOOGLE_REDIRECT_URI: "http://127.0.0.1:8787/auth/callback",
                  SPOTIFY_CLIENT_ID: "test-client-id",
                  SPOTIFY_CLIENT_SECRET: "test-client-secret",
                  SPOTIFY_REDIRECT_URI:
                    "http://127.0.0.1:8787/connect/spotify/callback",
                  LASTFM_API_KEY: "test-lastfm-key",
                  TOKEN_ENCRYPTION_KEY:
                    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
                  // signedInListener("owner") is the Owner
                  OWNER_EMAIL: "owner@example.com",
                  TEST_MIGRATIONS: migrations,
                },
              },
            }),
          ],
          test: {
            name: "workers",
            include: ["test/**/*.test.ts"],
            setupFiles: ["./test/setup.ts"],
          },
        },
        // Pages render in a browser, so their tests need a DOM, which the Workers runtime lacks
        {
          extends: true,
          test: {
            name: "dom",
            include: ["test/**/*.test.tsx"],
            environment: "happy-dom",
            setupFiles: ["./test/dom-setup.ts"],
          },
        },
      ],
    },
  };
});
