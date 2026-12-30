import { expect, type Page, test } from "@playwright/test";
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
    let leadUrl = "";
    // Found by address, not by its English name: a dentist may read the app in Spanish.
    const editLink = (on: Page) => on.locator(`a[href="${leadUrl}/edit"]`);

    await test.step("reception adds a lead with a wrong phone", async () => {
      await page.goto("/leads/new");
      await page.getByLabel("Name", { exact: true }).fill(`Lola ${surname}`);
      await page.getByLabel("Phone").fill("600 000");
      await page.getByLabel("How did they find you?").selectOption("phone");
      await page.getByRole("button", { name: "Add lead" }).click();
      await expect(page.getByRole("heading", { level: 1, name: `Lola ${surname}` })).toBeVisible();
      leadUrl = new URL(page.url()).pathname;
    });

    await test.step("opens Edit, filled in with the lead's details", async () => {
      await expect(page.getByRole("link", { name: "Edit", exact: true })).toHaveAttribute(
        "href",
        `${leadUrl}/edit`,
      );
      await editLink(page).click();
      await expect(page).toHaveURL(new RegExp(`${leadUrl}/edit$`));
      await expect(page.getByRole("heading", { level: 1, name: "Edit lead" })).toBeVisible();
      await expect(page.getByLabel("Name", { exact: true })).toHaveValue(`Lola ${surname}`);
      await expect(page.getByLabel("Phone")).toHaveValue("600 000");
    });

    await test.step("without a phone or an email the form stays open", async () => {
      await page.getByLabel("Phone").fill("");
      await page.getByLabel("Email").fill("");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Add a phone number or an email.")).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${leadUrl}/edit$`));
      await expect(page.getByLabel("Name", { exact: true })).toHaveValue(`Lola ${surname}`);
    });

    await test.step("saving goes back to the lead with the new details", async () => {
      await page.getByLabel("Name", { exact: true }).fill(`Dolores ${surname}`);
      await page.getByLabel("Phone").fill(phone);
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByRole("heading", { level: 1, name: `Dolores ${surname}` })).toBeVisible();
      await expect(page.getByRole("status").filter({ hasText: "Lead updated" })).toBeVisible();
      await expect(page.getByRole("link", { name: phone })).toBeVisible();
      // The notice belongs to the save, not to the address: once shown, `updated` leaves the URL.
      await expect(page).toHaveURL(new RegExp(`${leadUrl}$`));
    });

    await test.step("reloading or coming back does not say Lead updated again", async () => {
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: `Dolores ${surname}` })).toBeVisible();
      await expect(page.getByRole("status").filter({ hasText: "Lead updated" })).toHaveCount(0);
      await page.goto("/leads");
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`${leadUrl}$`));
      await expect(page.getByRole("heading", { level: 1, name: `Dolores ${surname}` })).toBeVisible();
      await expect(page.getByRole("status").filter({ hasText: "Lead updated" })).toHaveCount(0);
    });

    await test.step("the notice takes only `updated` out of the address", async () => {
      await page.goto(`${leadUrl}?page=1&updated=1`);
      await expect(page.getByRole("status").filter({ hasText: "Lead updated" })).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${leadUrl}\\?page=1$`));
    });

    await test.step("the lead list finds it by the new phone", async () => {
      await page.goto(`/leads?q=${phone}`);
      await expect(page.getByRole("table").getByRole("link", { name: `Dolores ${surname}` })).toBeVisible();
    });

    await test.step("a dentist sees the lead without Edit", async () => {
      const dentist = await pageAs(browser, "elena");
      await dentist.goto(leadUrl);
      await expect(dentist.getByRole("heading", { level: 1, name: `Dolores ${surname}` })).toBeVisible();
      await expect(editLink(dentist)).toHaveCount(0);
      await dentist.context().close();
    });
  });

  test("a converted lead has no Edit button and opens the patient record", async ({ page }) => {
    const name = `Nico Converted${unique()}`;
    let leadUrl = "";
    await test.step("reception converts a new lead", async () => {
      await page.goto("/leads/new");
      await page.getByLabel("Name", { exact: true }).fill(name);
      await page.getByLabel("Phone").fill(`6${Date.now().toString().slice(-8)}`);
      await page.getByLabel("How did they find you?").selectOption("phone");
      await page.getByRole("button", { name: "Add lead" }).click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      leadUrl = new URL(page.url()).pathname;
      await expect(page.locator(`a[href="${leadUrl}/edit"]`)).toHaveCount(1);
      await page.getByRole("button", { name: "Convert to patient" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Convert to patient" }).click();
      await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);
    });

    await test.step("its page offers the patient record, not Edit", async () => {
      await page.goto(leadUrl);
      await expect(page.getByRole("link", { name: "Open patient record" })).toBeVisible();
      await expect(page.locator(`a[href="${leadUrl}/edit"]`)).toHaveCount(0);
    });

    await test.step("its edit address sends them to the patient record", async () => {
      await page.goto(`${leadUrl}/edit`);
      await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);
    });
  });
});
