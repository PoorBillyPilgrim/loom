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

  // A route path left stale after a move would otherwise pass with no chains
  it("rejects a module that doesn't exist", () => {
    expect(() =>
      browserImportChains("/src/routes/missing.tsx", isServerOnly),
    ).toThrow("/src/routes/missing.tsx");
  });

  it("stops at server functions", () => {
    expect(browserImportChains("/src/queries/seeds.ts", isServerOnly)).toEqual(
      [],
    );
  });
});

const ROUTE_FILES = [
  "/src/routes/__root.tsx",
  "/src/routes/index.tsx",
  "/src/routes/_signedIn.tsx",
  "/src/routes/_signedIn/explore.tsx",
  "/src/routes/_signedIn/inbox.tsx",
  "/src/routes/_signedIn/connections.tsx",
  "/src/routes/_signedIn/chat.tsx",
  "/src/routes/_signedIn/upload.tsx",
  "/src/routes/_signedIn/listening.tsx",
];

describe("Pages in the browser", () => {
  // A page left off the list would reach the browser unchecked
  it("checks every page", () => {
    expect(
      Object.keys(import.meta.glob("/src/routes/**/*.tsx")).sort(),
    ).toEqual([...ROUTE_FILES].sort());
  });

  it.each(ROUTE_FILES)("%s imports no server-only code", route => {
    expect(browserImportChains(route, isServerOnly)).toEqual([]);
  });
});
