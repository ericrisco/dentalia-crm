import { expect, test } from "@playwright/test";
import { pageAs, session, unique } from "./people";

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

test.describe("correcting a lead", () => {
  test.use({ storageState: session("rocio") });

  test("reception fixes a mistyped phone and name, and search finds the new ones", async ({
    page,
    browser,
  }) => {
    const surname = `Typo${unique()}`;
    const phone = `6${Date.now().toString().slice(-8)}`;
    await page.goto("/leads/new");
    await page.getByLabel("Name", { exact: true }).fill(`Lola ${surname}`);
    await page.getByLabel("Phone").fill("600 000");
    await page.getByLabel("How did they find you?").selectOption("phone");
    await page.getByRole("button", { name: "Add lead" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `Lola ${surname}` })).toBeVisible();
    const leadUrl = new URL(page.url()).pathname;

    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Edit lead" })).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(`Lola ${surname}`);
    await page.getByLabel("Phone").fill("");
    await page.getByLabel("Email").fill("");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Add a phone number or an email.")).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(`Lola ${surname}`);

    await page.getByLabel("Name", { exact: true }).fill(`Dolores ${surname}`);
    await page.getByLabel("Phone").fill(phone);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(new RegExp(`${leadUrl}\\?updated=1$`));
    await expect(page.getByRole("heading", { level: 1, name: `Dolores ${surname}` })).toBeVisible();
    await expect(page.getByText("Lead updated")).toBeVisible();
    await expect(page.getByText(phone).first()).toBeVisible();

    await page.goto(`/leads?q=${phone}`);
    await expect(page.getByRole("link", { name: `Dolores ${surname}` })).toBeVisible();

    const dentist = await pageAs(browser, "elena");
    await dentist.goto(leadUrl);
    await expect(dentist.getByRole("heading", { level: 1, name: `Dolores ${surname}` })).toBeVisible();
    await expect(dentist.getByRole("link", { name: "Edit", exact: true })).toHaveCount(0);
  });

  test("a converted lead has no Edit button and opens the patient record", async ({ page }) => {
    const name = `Nico Converted${unique()}`;
    await page.goto("/leads/new");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Phone").fill(`6${Date.now().toString().slice(-8)}`);
    await page.getByLabel("How did they find you?").selectOption("phone");
    await page.getByRole("button", { name: "Add lead" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    const leadUrl = new URL(page.url()).pathname;
    await page.getByRole("button", { name: "Convert to patient" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Convert to patient" }).click();
    await expect(page).toHaveURL(/\/patients\//);

    await page.goto(leadUrl);
    await expect(page.getByRole("link", { name: "Open patient record" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Edit", exact: true })).toHaveCount(0);
    await page.goto(`${leadUrl}/edit`);
    await expect(page).toHaveURL(/\/patients\//);
  });
});
