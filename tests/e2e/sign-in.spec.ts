import { expect, test } from "@playwright/test";
import { emailOf, PASSWORD } from "./people";

test("asks a visitor to log in and says so when the password is wrong", async ({ page }) => {
  await page.goto("/tasks");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill(emailOf("rocio"));
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await page.getByLabel("Email").fill(emailOf("rocio"));
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Today/ })).toBeVisible();
});

test("says once that the password changed, and keeps the rest of the address", async ({ page }) => {
  await page.goto("/login?next=a&reset=1");
  const notice = page
    .getByRole("status")
    .filter({ hasText: "Your password has changed. Log in with the new one." });
  await expect(notice).toBeVisible();
  await expect(page).toHaveURL(/\/login\?next=a$/);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Your password has changed" })).toHaveCount(0);
});

test("logs out", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(emailOf("laura"));
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: /Laura Gimeno/ }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/patients");
  await expect(page).toHaveURL(/\/login/);
});
