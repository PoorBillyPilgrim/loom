import { describe, expect, it } from "vitest";
import { browserImportChains } from "../helpers/import-graph";

// Database access, token encryption and Spotify calls only run on the server
const SERVER_ONLY = [
  "drizzle-orm",
  "@tanstack/react-start/server",
  "/src/db/",
  "/src/auth/crypto",
  "/src/spotify/client",
  "/src/spotify/access-token",
];

function isServerOnly(module: string): boolean {
  return SERVER_ONLY.some(serverOnly => module.startsWith(serverOnly));
}

describe("browserImportChains", () => {
  it("follows value imports and skips type-only ones", () => {
    // client.ts only imports the Db type from @/db/client, but access-token.ts uses @/db/schema
    expect(
      browserImportChains("/src/spotify/client.ts", module =>
        module.startsWith("/src/db/"),
      ),
    ).toEqual([
      "src/spotify/client.ts → src/spotify/access-token.ts → src/db/schema.ts",
    ]);
  });

  it("stops at server functions", () => {
    expect(browserImportChains("/src/queries/seeds.ts", isServerOnly)).toEqual(
      [],
    );
  });
});

describe("Pages in the browser", () => {
  it.each([
    "/src/routes/__root.tsx",
    "/src/routes/index.tsx",
    "/src/routes/explore.tsx",
    "/src/routes/connections.tsx",
    "/src/routes/conversation.tsx",
    "/src/routes/upload.tsx",
    "/src/routes/listening.tsx",
  ])("%s imports no server-only code", route => {
    expect(browserImportChains(route, isServerOnly)).toEqual([]);
  });
});
