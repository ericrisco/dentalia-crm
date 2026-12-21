import { expect, type Page, test } from "@playwright/test";
import { pageAs } from "./people";

async function isRefused(page: Page, path: string) {
  await page.goto(path);
  await expect(
    page.getByRole("heading", { level: 1, name: "You do not have access to this screen" }),
  ).toBeVisible();
}

test("reception sees neither the reports nor clinical notes", async ({ browser }) => {
  const page = await pageAs(browser, "rocio");
  await isRefused(page, "/reports");
  expect((await page.request.get("/api/reports")).status()).toBe(403);
  await expect(page.getByRole("link", { name: "Reports" })).toHaveCount(0);
  await page.goto("/patients");
  await page.getByRole("table").getByRole("link").first().click();
  await expect(page.getByRole("link", { name: "Plans and quotes" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Clinical notes" })).toHaveCount(0);
});

test("a hygienist sees treatments but no money", async ({ browser }) => {
  const page = await pageAs(browser, "laura");
  await isRefused(page, "/pipeline");
  await page.goto("/patients");
  await expect(page.getByRole("columnheader", { name: "Last visit" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Open quotes" })).toHaveCount(0);
});

test("the data protection officer reads the access log and nothing else", async ({ browser }) => {
  const page = await pageAs(browser, "pilar");
  await isRefused(page, "/patients");
  await page.goto("/audit");
  await expect(page.getByRole("table")).toBeVisible();
  await page.getByRole("link", { name: "Check integrity" }).click();
  await expect(page.getByText(/intact/i).first()).toBeVisible();
});
