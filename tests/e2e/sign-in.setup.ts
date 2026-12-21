import { expect, test as setup } from "@playwright/test";
import { emailOf, PASSWORD, PEOPLE, session } from "./people";

for (const person of PEOPLE) {
  setup(`sign in as ${person}`, async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(emailOf(person));
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).not.toHaveURL(/login/);
    await page.context().storageState({ path: session(person) });
  });
}
