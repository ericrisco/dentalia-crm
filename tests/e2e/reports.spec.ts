import { expect, type Locator, type Page, test } from "@playwright/test";
import { session } from "./people";

test.use({ storageState: session("ana") });

const needsAction = (page: Page) =>
  page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: "Needs action" }) });
const numberOf = async (link: Locator) => Number(await link.locator("span").first().textContent());
const tabCount = async (page: Page, label: string) =>
  Number(
    await page
      .getByRole("link", { name: new RegExp(`^${label}\\s*\\d+$`) })
      .locator("span")
      .textContent(),
  );

test("Needs action sits above the period and opens the lists where the work is done", async ({ page }) => {
  await page.goto("/reports");
  const block = needsAction(page);
  const lines = block.getByRole("listitem");
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText("more than 7 days");
  await expect(lines.nth(1)).toContainText("first answer");
  await expect(lines.nth(2)).toContainText("recall");
  // The block comes before the period buttons.
  const blockTop = (await block.boundingBox())!.y;
  const periodTop = (await page.getByRole("navigation", { name: "Period" }).boundingBox())!.y;
  expect(blockTop).toBeLessThan(periodTop);

  const quotes = block.getByRole("link", { name: /with no answer for more than 7 days/ });
  await expect(quotes).toHaveAttribute("href", "/pipeline?board=plans&waiting=1");
  const leads = block.getByRole("link", { name: /with no first answer after 15 min/ });
  await expect(leads).toHaveAttribute("href", "/leads?late=1");
  const recalls = block.getByRole("link", { name: /overdue recalls?$/ });
  await expect(recalls).toHaveAttribute("href", "/recall?view=overdue");
  const texts = await lines.allInnerTexts();

  await test.step("the numbers do not follow the period", async () => {
    await page.goto("/reports?period=year");
    await expect(lines).toHaveText(texts, { useInnerText: true });
    await page.goto("/reports?from=2026-01-01&to=2026-01-31");
    await expect(lines).toHaveText(texts, { useInnerText: true });
  });

  await test.step("each number is the number of rows of its list", async () => {
    const late = await numberOf(leads);
    const overdue = await numberOf(recalls);
    await leads.click();
    await expect(page).toHaveURL(/\/leads\?late=1$/);
    expect(await tabCount(page, "All")).toBe(late);
    await page.goto("/reports");
    await recalls.click();
    await expect(page).toHaveURL(/\/recall\?view=overdue$/);
    expect(await tabCount(page, "Overdue")).toBe(overdue);
  });
});
