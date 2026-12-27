import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const isClient = (source: string) => /^\s*["']use client["']/.test(source);

function resolve(specifier: string): string | null {
  if (!specifier.startsWith("@/")) return null;
  const base = path.join("src", specifier.slice(2));
  for (const file of [`${base}.tsx`, `${base}.ts`, path.join(base, "index.tsx"), path.join(base, "index.ts")])
    if (existsSync(file)) return file;
  return null;
}

/** Value imports of a server file that come from "use client" modules and are not components. */
function clientValues(file: string): string[] {
  const found: string[] = [];
  const source = readFileSync(file, "utf8");
  for (const [, clause = "", specifier = ""] of source.matchAll(
    /import\s+(?!type\s)([^;]*?)\s+from\s+["']([^"']+)["']/g,
  )) {
    const target = resolve(specifier);
    if (!target || !isClient(readFileSync(target, "utf8"))) continue;
    const named = clause.match(/\{([^}]*)\}/)?.[1] ?? "";
    for (const part of named.split(",")) {
      const name = part.trim();
      if (!name || name.startsWith("type ")) continue;
      const local = name.split(/\s+as\s+/).pop()!;
      if (!/^[A-Z]/.test(local) || /^[A-Z0-9_]+$/.test(local))
        found.push(`${file}: ${local} from ${specifier}`);
    }
  }
  return found;
}

describe("server components and client modules", () => {
  it("take only components from a 'use client' module", () => {
    const servers = globSync("src/**/*.{ts,tsx}").filter((file) => !isClient(readFileSync(file, "utf8")));
    expect(servers.flatMap(clientValues)).toEqual([]);
  });
});
