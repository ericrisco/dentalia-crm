import { expect, test } from "@playwright/test";
import { session } from "./people";

test.use({ storageState: session("javier") });

test("keeps the patient filters when moving between pages", async ({ page }) => {
  await page.goto("/patients?source=referral");
  const pages = page.getByRole("navigation", { name: /^Page 1 of / });
  await expect(pages.getByRole("link", { name: "Next" })).toHaveAttribute(
    "href",
    "/patients?source=referral&page=2",
  );
  await pages.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/\/patients\?source=referral&page=2$/);
  await expect(page.getByLabel("Source")).toHaveValue("referral");
  await expect(page.getByRole("link", { name: "Clear filters" })).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: /^Page 2 of / }).getByRole("link", { name: "Previous" }),
  ).toHaveAttribute("href", "/patients?source=referral&page=1");
});
