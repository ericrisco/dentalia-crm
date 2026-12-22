import { expect, test } from "@playwright/test";
import { session } from "./people";

test.use({ storageState: session("ana") });

test("steps one calendar day on the days the clocks change", async ({ page }) => {
  const next = page.getByRole("link", { name: "Next day" });
  const previous = page.getByRole("link", { name: "Previous day" });

  await page.goto("/agenda?date=2027-10-31");
  await expect(next).toHaveAttribute("href", /date=2027-11-01/);
  await next.click();
  await expect(page).toHaveURL(/date=2027-11-01/);
  await expect(previous).toHaveAttribute("href", /date=2027-10-31/);

  await page.goto("/agenda?date=2027-03-29");
  await expect(previous).toHaveAttribute("href", /date=2027-03-28/);
  await previous.click();
  await expect(page).toHaveURL(/date=2027-03-28/);
  await expect(next).toHaveAttribute("href", /date=2027-03-29/);
  await expect(previous).toHaveAttribute("href", /date=2027-03-27/);

  await page.goto("/agenda?date=2027-06-15&view=professional");
  await expect(next).toHaveAttribute("href", /date=2027-06-16/);
  await expect(next).toHaveAttribute("href", /view=professional/);
  await expect(previous).toHaveAttribute("href", /date=2027-06-14/);
});

test("still steps the week view by seven days", async ({ page }) => {
  await page.goto("/agenda?date=2027-10-27&view=week");
  await expect(page.getByRole("link", { name: "Next week" })).toHaveAttribute("href", /date=2027-11-03/);
  await expect(page.getByRole("link", { name: "Previous week" })).toHaveAttribute("href", /date=2027-10-20/);
});
