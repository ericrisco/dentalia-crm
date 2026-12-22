import { expect, test } from "@playwright/test";
import { session } from "./people";

test.use({ storageState: session("javier") });

test("a search with no match says so and clears back to the leads", async ({ page }) => {
  await page.goto("/leads?q=zzzz");
  await expect(page.getByText("No lead matches", { exact: true })).toBeVisible();
  await expect(page.getByText("Check the spelling or remove a filter.")).toBeVisible();
  await expect(page.getByText("No leads yet")).toHaveCount(0);
  // Only the page header keeps New lead; the empty state offers to clear instead.
  await expect(page.getByRole("link", { name: "New lead" })).toHaveCount(1);
  const clear = page.getByRole("link", { name: "Clear filters" });
  await expect(clear).toHaveCount(2);
  await clear.last().click();
  await expect(page).toHaveURL(/\/leads$/);
  await expect(page.locator('a[href^="/leads/"][href*="-"]').first()).toBeVisible();
});
