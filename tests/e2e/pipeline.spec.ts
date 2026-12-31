import { expect, test } from "@playwright/test";
import { session } from "./people";

test.use({ storageState: session("marta") });

const column = "Presented";

test("moves a card with the keyboard alone", async ({ page }) => {
  await page.goto("/pipeline");
  const presented = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 2, name: column }) });
  const menu = presented.getByRole("button", { name: /^Move / }).first();
  const name = (await menu.getAttribute("aria-label"))!.replace(/^Move /, "");
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.type("Foll");
  await page.keyboard.press("Enter");
  await expect(page.getByText(`${name} moved to Follow-up`)).toBeVisible();
});

test("asks why before a quote is marked as rejected", async ({ page }) => {
  await page.goto("/pipeline");
  const followUp = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 2, name: "Follow-up" }) });
  await followUp
    .getByRole("button", { name: /^Move / })
    .last()
    .click();
  await page.getByRole("menuitem", { name: "Rejected" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Mark as rejected" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Why did they say no?").selectOption("price");
  await dialog.getByRole("button", { name: "Mark as rejected" }).click();
  await expect(page.getByText("Quote marked as rejected")).toBeVisible();
});

test.describe("as the manager", () => {
  test.use({ storageState: session("ana") });

  test("the board tabs never show a vertical scrollbar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/pipeline");
    const tabs = page.getByRole("navigation", { name: "Pipeline", exact: true });
    await expect(tabs.getByRole("link", { name: "New patients" })).toBeVisible();
    const box = await tabs.evaluate((nav) => ({
      fits: nav.scrollHeight <= nav.clientHeight,
      overflowY: getComputedStyle(nav).overflowY,
    }));
    expect(box).toEqual({ fits: true, overflowY: "hidden" });

    await page.setViewportSize({ width: 375, height: 800 });
    expect(await tabs.evaluate((nav) => getComputedStyle(nav).overflowX)).toBe("auto");
  });

  // Here, not in a file of its own: the rejection above changes the quotes waiting for an answer.
  test("the quotes waiting more than 7 days on Reports are the cards of the filtered board", async ({
    page,
  }) => {
    const header = (stage: string) => page.getByRole("heading", { level: 2, name: new RegExp(`^${stage}`) });
    const count = async (stage: string) => Number(await header(stage).locator("span").textContent());
    await page.goto("/pipeline?board=plans");
    const presentedAll = await count("Presented");

    await page.goto("/reports");
    const block = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { level: 2, name: "Needs action" }) });
    const line = block.getByRole("link", { name: /with no answer for more than 7 days/ });
    const number = Number(await line.locator("span").first().textContent());
    expect(number).toBeGreaterThan(0);
    await line.click();

    await expect(page).toHaveURL(/\/pipeline\?board=plans&waiting=1$/);
    const waiting = page.locator('select[name="waiting"]');
    await expect(waiting).toHaveCount(1);
    await expect(waiting).toHaveValue("1");
    expect((await count("Presented")) + (await count("Follow-up"))).toBe(number);
    for (const stage of ["Draft", "Accepted", "In treatment", "Rejected"]) expect(await count(stage)).toBe(0);
    // An old quote is on the board; the ones presented this week are not.
    const presented = page.getByRole("listitem").filter({ has: header("Presented") });
    await expect(presented.getByRole("link").first()).toBeVisible();
    expect(await count("Presented")).toBeLessThan(presentedAll);

    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await expect(page).toHaveURL(/waiting=1/);
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(/\/pipeline\?board=plans$/);
    await expect(waiting).toHaveValue("");
    expect(await count("Presented")).toBeGreaterThanOrEqual(presentedAll);
  });
});
