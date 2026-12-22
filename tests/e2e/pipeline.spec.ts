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
});
