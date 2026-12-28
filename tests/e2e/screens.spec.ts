import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { pageAs, session } from "./people";

test.use({ storageState: session("javier") });

const SCREENS = [
  "/",
  "/tasks",
  "/leads",
  "/leads/new",
  "/patients",
  "/patients/new",
  "/pipeline",
  "/pipeline?board=leads",
  "/agenda",
  "/agenda?view=week",
  "/agenda/new",
  "/agenda/confirm",
  "/recall",
  "/reports",
  "/drafts",
  "/audit",
  "/account",
  "/settings",
  "/settings/staff",
  "/settings/rooms",
  "/settings/catalogue",
  "/settings/prices",
  "/settings/follow-up",
  "/settings/agents",
];

for (const [device, viewport] of Object.entries({
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
})) {
  test(`every screen is accessible and fits on a ${device}`, async ({ page }) => {
    test.setTimeout(180_000);
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(`${page.url()}: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`${page.url()}: ${message.text()}`);
    });
    await page.setViewportSize(viewport);
    const check = async (screen: string) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      for (const { id, nodes } of violations)
        problems.push(`${screen}: ${id} ${nodes.map((n) => n.target).join(" | ")}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) problems.push(`${screen}: ${overflow}px too wide`);
    };
    for (const screen of SCREENS) {
      expect((await page.goto(screen))?.status(), screen).toBe(200);
      await check(screen);
    }
    for (const [list, prefix] of [
      ["/leads", "/leads/"],
      ["/patients", "/patients/"],
      ["/pipeline", "/plans/"],
      ["/agenda", "/agenda/"],
    ] as const) {
      await page.goto(list);
      const hrefs = await page
        .locator("a")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
      const record = hrefs.find((href) => new RegExp(`^${prefix}[0-9a-f-]{36}$`).test(href));
      if (!record) continue;
      await page.goto(record);
      await check(`${prefix}[id]`);
      if (prefix === "/patients/") {
        await page.goto(`${record}?tab=privacy`);
        await check("/patients/[id]?tab=privacy");
      }
      if (prefix === "/plans/") {
        await page.goto(record.replace("/plans/", "/quote/"));
        await check("/quote/[id]");
      }
    }
    expect(problems).toEqual([]);
  });
}

test("the menu works on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Patients" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Patients" })).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("each person reads the app in their language", async ({ browser }) => {
  // Nobody else uses this person: the language belongs to the account, not to the browser.
  const page = await pageAs(browser, "elena");
  await page.goto("/account");
  await page.getByRole("main").getByRole("button", { name: "Español" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tu cuenta" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es-ES");
});
