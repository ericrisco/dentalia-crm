import { expect, test } from "@playwright/test";
import { session, unique } from "./people";

test.use({ storageState: session("rocio") });

test("books a visit in the next free slot and refuses to book over it", async ({ page }) => {
  const surname = `Agenda${unique()}`;
  await page.goto("/patients/new");
  await page.getByLabel("First name").fill("Nico");
  await page.getByLabel("Last names").fill(surname);
  await page.getByLabel("Phone").fill(`7${Date.now().toString().slice(-8)}`);
  await page.getByRole("button", { name: "Create record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Nico ${surname}` })).toBeVisible();

  const book = async () => {
    await page.getByRole("combobox", { name: "Patient", exact: true }).fill(surname);
    await page.getByRole("option", { name: new RegExp(surname) }).click();
  };
  await page.goto("/agenda/new");
  await book();
  await page.getByText("Next free slots").waitFor();
  await page.getByRole("group", { name: "Next free slots" }).getByRole("button").last().click();
  const day = await page.getByLabel("Date").inputValue();
  const time = await page.getByLabel("Time").inputValue();
  await page.getByRole("button", { name: "Book visit" }).click();
  await expect(page.getByText("Booked", { exact: true }).first()).toBeVisible();

  await page.goto(`/agenda?date=${day}`);
  await expect(page.getByText(new RegExp(surname)).first()).toBeVisible();

  await page.goto("/agenda/new");
  await book();
  await page.getByLabel("Date").fill(day);
  await page.getByLabel("Time").fill(time);
  await page.getByRole("button", { name: "Book visit" }).click();
  await expect(page.getByText(/is already booked at that time/)).toBeVisible();
});
