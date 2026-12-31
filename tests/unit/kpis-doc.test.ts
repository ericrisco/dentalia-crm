import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const doc = readFileSync("docs/kpis.md", "utf8");
const section = doc.split(/^## Needs action$/m)[1]?.split(/^## /m)[0] ?? "";

describe("docs/kpis.md", () => {
  it("explains the Needs action block of Reports", () => {
    expect(doc).toMatch(/^## Needs action$/m);
    for (const href of ["/pipeline?board=plans&waiting=1", "/leads?late=1", "/recall?view=overdue"])
      expect(section).toContain(href);
    expect(section).toMatch(/today/i);
    expect(section).toMatch(/period/i);
    for (const source of ["quotesWaitingCount", "waitingLeads", "recallCounts"])
      expect(section).toContain(source);
  });

  it("does not claim in its introduction that every figure comes from kpis.ts", () => {
    const intro = doc.split(/^## /m)[0] ?? "";
    expect(intro).not.toMatch(/^Every figure/m);
    expect(intro).toContain("kpis.ts");
    expect(intro).toContain("[Needs action](#needs-action)");
  });
});
