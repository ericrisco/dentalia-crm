import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// `db:seed` and `db:migrate` run with tsx under the react-server condition. There "next-intl"
// resolves to a React build without useContext and the script dies at import (#57 broke e2e).

function resolve(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? path.join("src", specifier.slice(2))
    : specifier.startsWith(".")
      ? path.join(path.dirname(from), specifier)
      : null;
  if (!base) return null;
  for (const file of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")])
    if (existsSync(file)) return file;
  return null;
}

/** Files reached from the entries through value imports, with the "next-intl" imports among them. */
function nextIntlImports(entries: string[]): string[] {
  const seen = new Set<string>();
  const found: string[] = [];
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const [, specifier = ""] of source.matchAll(
      /(?:import|export)\s+(?!type\s)(?:[^;]*?\s+from\s+)?["']([^"']+)["']/g,
    )) {
      if (specifier === "next-intl") found.push(file);
      const target = resolve(file, specifier);
      if (target) queue.push(target);
    }
  }
  return found;
}

describe("database scripts", () => {
  it("do not import next-intl, which fails under the react-server condition", () => {
    expect(nextIntlImports(["src/server/db/seed/run.ts", "src/server/db/migrate.ts"])).toEqual([]);
  });
});
