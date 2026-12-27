// Raw source of every app module, keyed like "/src/routes/explore.tsx"
const SOURCES = import.meta.glob<string>("/src/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

// TanStack Start strips server function handlers from the browser build,
// so whatever they import never reaches the browser
const SERVER_FUNCTIONS = "/src/server/";

const IMPORT =
  /^\s*(?:import|export)\s+(type\s+)?(?:([\s\S]*?)\s+from\s+)?["']([^"']+)["']/gm;

/** Imports that survive into the browser, e.g. "@/core/errors" but not `import type` */
function valueImports(source: string): string[] {
  const specifiers: string[] = [];
  for (const [, typeOnly, bindings, specifier] of source.matchAll(IMPORT)) {
    if (typeOnly) continue;
    const named = bindings?.match(/\{([\s\S]*)\}/)?.[1];
    const onlyTypes =
      named !== undefined &&
      !bindings
        ?.replace(/\{[\s\S]*\}/, "")
        .replace(/,/g, "")
        .trim() &&
      named
        .split(",")
        .map(name => name.trim())
        .filter(Boolean)
        .every(name => name.startsWith("type "));
    if (!onlyTypes) specifiers.push(specifier);
  }
  return specifiers;
}

function resolve(from: string, specifier: string): string {
  const base = specifier.startsWith("@/")
    ? `/src/${specifier.slice(2)}`
    : specifier.startsWith(".")
      ? new URL(specifier, `file://${from}`).pathname
      : specifier;
  if (!base.startsWith("/src/")) return specifier;
  return (
    [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
      path => path in SOURCES,
    ) ?? base
  );
}

/**
 * Every import chain from a module that the browser would load and that ends in
 * a module matching `forbidden`, e.g. "src/routes/explore.tsx → drizzle-orm"
 */
export function browserImportChains(
  entry: string,
  forbidden: (module: string) => boolean,
): string[] {
  if (!(entry in SOURCES)) throw new Error(`No module at ${entry}`);
  const chains: string[] = [];
  const seen = new Set<string>();

  function walk(module: string, chain: string[]) {
    if (forbidden(module)) {
      chains.push(
        [...chain, module].map(m => m.replace(/^\//, "")).join(" → "),
      );
      return;
    }
    if (seen.has(module) || module.startsWith(SERVER_FUNCTIONS)) return;
    seen.add(module);
    const source = SOURCES[module];
    if (source === undefined) return;
    for (const specifier of valueImports(source)) {
      walk(resolve(module, specifier), [...chain, module]);
    }
  }

  walk(entry, []);
  return chains;
}
