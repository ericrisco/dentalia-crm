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

/** Tomorrow in the clinic, as the notice writes it, in parts so the order of the locale does not matter. */
const tomorrowParts = () => {
  const date = new Date(Date.now() + 86_400_000);
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en", { ...options, timeZone: "Europe/Madrid" }).format(date);
  return [part({ weekday: "long" }), part({ month: "long" }), part({ day: "numeric" })];
};

test("after a cancel, reception leaves a call to give a new date", async ({ page }) => {
  const surname = `Rebook${unique()}`;
  await page.goto("/patients/new");
  await page.getByLabel("First name").fill("Iria");
  await page.getByLabel("Last names").fill(surname);
  await page.getByLabel("Phone").fill(`7${Date.now().toString().slice(-8)}`);
  await page.getByRole("button", { name: "Create record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Iria ${surname}` })).toBeVisible();
  const patientId = page.url().split("/").pop();

  await page.goto(`/agenda/new?patient=${patientId}`);
  await page.getByText("Next free slots").waitFor();
  await page.getByRole("group", { name: "Next free slots" }).getByRole("button").last().click();
  const day = await page.getByLabel("Date").inputValue();
  await page.getByRole("button", { name: "Book visit" }).click();
  await expect(page).toHaveURL(`/agenda?date=${day}`);
  const visit = await page
    .getByRole("main")
    .locator('a[href^="/agenda/"]')
    .filter({ hasText: surname })
    .first()
    .getAttribute("href");

  await page.goto(visit!);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(main.getByText("Visit cancelled. Leave a call to give a new date?")).toBeVisible();
  // The question belongs to the cancel, not to the address: once shown, `cancelled` leaves the URL.
  await expect(page).toHaveURL(visit!);
  const leave = main.getByRole("button", { name: "Leave a call" });
  await expect(leave).toBeFocused();
  await expect(main.getByRole("button", { name: "No, thanks" })).toBeVisible();

  await page.keyboard.press("Enter");
  const done = main.getByText(/^Call left in Tasks for /);
  await expect(done).toBeVisible();
  for (const part of tomorrowParts()) await expect(done).toContainText(part);
  await expect(done).toBeFocused();
  await expect(leave).toHaveCount(0);
  // The refresh after leaving the call neither drops the notice nor puts the flag back in the address.
  await expect(page).toHaveURL(visit!);
  await expect(done).toBeVisible();

  const tasks = await main.getByRole("link", { name: "Open Tasks" }).getAttribute("href");

  // Reloading neither asks again nor says again what was left.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(surname) })).toBeVisible();
  await expect(main.getByText(/Leave a call to give a new date|Call left in Tasks/)).toHaveCount(0);

  await page.goto(tasks!);
  await expect(page).toHaveURL(/\/tasks\?/);
  // The demo clinic works in Spanish, so the call is titled in Spanish whatever the reader's language.
  const call = page.getByRole("main").getByRole("listitem").filter({ hasText: surname });
  await expect(call).toHaveCount(1);
  await expect(call).toContainText("Llamar para dar otra cita");
  await expect(call).toContainText("Phone");

  // Opened again later, the visit does not ask.
  await page.goto(visit!);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(surname) })).toBeVisible();
  await expect(main.getByRole("button", { name: "Leave a call" })).toHaveCount(0);
  await expect(main.getByText(/Leave a call to give a new date|Call left in Tasks/)).toHaveCount(0);
});

test("the question after a cancel does not come back on reload or Back", async ({ page }) => {
  const surname = `Once${unique()}`;
  await page.goto("/patients/new");
  await page.getByLabel("First name").fill("Nuria");
  await page.getByLabel("Last names").fill(surname);
  await page.getByLabel("Phone").fill(`7${Date.now().toString().slice(-8)}`);
  await page.getByRole("button", { name: "Create record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Nuria ${surname}` })).toBeVisible();
  const patientId = page.url().split("/").pop();

  await page.goto(`/agenda/new?patient=${patientId}`);
  await page.getByText("Next free slots").waitFor();
  await page.getByRole("group", { name: "Next free slots" }).getByRole("button").last().click();
  const day = await page.getByLabel("Date").inputValue();
  await page.getByRole("button", { name: "Book visit" }).click();
  await expect(page).toHaveURL(`/agenda?date=${day}`);
  const visit = await page
    .getByRole("main")
    .locator('a[href^="/agenda/"]')
    .filter({ hasText: surname })
    .first()
    .getAttribute("href");

  await page.goto(visit!);
  const main = page.getByRole("main");
  const question = main.getByText("Visit cancelled. Leave a call to give a new date?");
  await main.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(question).toBeVisible();
  await expect(page).toHaveURL(visit!);
  await main.getByRole("button", { name: "No, thanks" }).click();
  await expect(question).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(surname) })).toBeVisible();
  await expect(main.getByText(/Leave a call to give a new date|Call left in Tasks/)).toHaveCount(0);

  await page.goto("/agenda");
  await page.goBack();
  await expect(page).toHaveURL(visit!);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(surname) })).toBeVisible();
  await expect(main.getByText(/Leave a call to give a new date|Call left in Tasks/)).toHaveCount(0);

  // Only `cancelled` leaves the address; other params stay.
  await page.goto(`${visit}?x=1&cancelled=1`);
  await expect(question).toBeVisible();
  await expect(page).toHaveURL(`${visit}?x=1`);
});

test("the offer after a cancel fits a phone with large buttons", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const surname = `Phone${unique()}`;
  await page.goto("/patients/new");
  await page.getByLabel("First name").fill("Olga");
  await page.getByLabel("Last names").fill(surname);
  await page.getByLabel("Phone").fill(`7${Date.now().toString().slice(-8)}`);
  await page.getByRole("button", { name: "Create record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Olga ${surname}` })).toBeVisible();
  const patientId = page.url().split("/").pop();
  await page.goto(`/agenda/new?patient=${patientId}`);
  await page.getByText("Next free slots").waitFor();
  await page.getByRole("group", { name: "Next free slots" }).getByRole("button").last().click();
  const day = await page.getByLabel("Date").inputValue();
  await page.getByRole("button", { name: "Book visit" }).click();
  await expect(page).toHaveURL(`/agenda?date=${day}`);
  const visit = await page
    .getByRole("main")
    .locator('a[href^="/agenda/"]')
    .filter({ hasText: surname })
    .first()
    .getAttribute("href");

  await page.goto(visit!);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Cancel late", exact: true }).click();
  await expect(main.getByRole("button", { name: "Leave a call" })).toBeFocused();
  const width = (await main.boundingBox())!.width;
  for (const name of ["Leave a call", "No, thanks"]) {
    const box = (await main.getByRole("button", { name }).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width, `${name} takes the whole width`).toBeGreaterThan(width * 0.7);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // "No, thanks" leaves nothing behind.
  await main.getByRole("button", { name: "No, thanks" }).click();
  await expect(main.getByRole("button", { name: "Leave a call" })).toHaveCount(0);
  await expect(page.locator("body")).not.toBeFocused();
  await page.goto("/tasks?owner=all&due=week");
  await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: surname })).toHaveCount(0);
});

test("a cancel can say why, and the visit and the history show it", async ({ page }) => {
  const surname = `Reason${unique()}`;
  await page.goto("/patients/new");
  await page.getByLabel("First name").fill("Uxia");
  await page.getByLabel("Last names").fill(surname);
  await page.getByLabel("Phone").fill(`7${Date.now().toString().slice(-8)}`);
  await page.getByRole("button", { name: "Create record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Uxia ${surname}` })).toBeVisible();
  const patient = new URL(page.url()).pathname;
  const book = async () => {
    await page.goto(`/agenda/new?patient=${patient.split("/").pop()}`);
    await page.getByText("Next free slots").waitFor();
    await page.getByRole("group", { name: "Next free slots" }).getByRole("button").last().click();
    const day = await page.getByLabel("Date").inputValue();
    await page.getByRole("button", { name: "Book visit" }).click();
    await expect(page).toHaveURL(`/agenda?date=${day}`);
    return (await page
      .getByRole("main")
      .locator('a[href^="/agenda/"]')
      .filter({ hasText: surname })
      .first()
      .getAttribute("href"))!;
  };
  const main = page.getByRole("main");

  const visit = await book();
  await page.goto(visit);
  const reason = main.locator('select[name="reason"]');
  await expect(reason).toHaveCount(1);
  await expect(main.getByLabel("Reason for cancelling (optional)")).toHaveValue("");

  // On a phone the longer label wraps instead of pushing the page sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(main.getByText("Reason for cancelling (optional)", { exact: true })).toBeVisible();
  await expect(reason).toBeVisible();
  await expect(main.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await reason.locator("option").allInnerTexts()).toEqual([
    "",
    "The patient asked",
    "The clinic",
    "Illness",
    "Work",
    "Price",
    "Other",
  ]);
  await reason.selectOption({ label: "Illness" });
  await main.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(main.getByText("Visit cancelled. Leave a call to give a new date?")).toBeVisible();
  await expect(page).toHaveURL(visit);
  const details = main.locator("dl");
  await expect(details.getByText("Reason for cancelling")).toBeVisible();
  await expect(details.getByText("Illness", { exact: true })).toBeVisible();
  await expect(main.locator('select[name="reason"]')).toHaveCount(0);

  await page.goto(patient);
  await expect(main.getByText(/: cancelled \(illness\)$/)).toHaveCount(1);

  // Without a reason: one press, as before, and no reason line.
  const other = await book();
  await page.goto(other);
  await main.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(main.getByText("Visit cancelled. Leave a call to give a new date?")).toBeVisible();
  await expect(page).toHaveURL(other);
  await expect(main.getByRole("heading", { level: 1, name: new RegExp(surname) })).toBeVisible();
  await expect(main.getByText("Reason for cancelling")).toHaveCount(0);
});

test("the part of the day that suits goes with the call, by keyboard on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const surname = `DayPart${unique()}`;
  await page.goto("/patients/new");
  await page.getByLabel("First name").fill("Aitana");
  await page.getByLabel("Last names").fill(surname);
  await page.getByLabel("Phone").fill(`7${Date.now().toString().slice(-8)}`);
  await page.getByRole("button", { name: "Create record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Aitana ${surname}` })).toBeVisible();
  const patientId = page.url().split("/").pop();
  await page.goto(`/agenda/new?patient=${patientId}`);
  await page.getByText("Next free slots").waitFor();
  await page.getByRole("group", { name: "Next free slots" }).getByRole("button").last().click();
  const day = await page.getByLabel("Date").inputValue();
  await page.getByRole("button", { name: "Book visit" }).click();
  await expect(page).toHaveURL(`/agenda?date=${day}`);
  const visit = await page
    .getByRole("main")
    .locator('a[href^="/agenda/"]')
    .filter({ hasText: surname })
    .first()
    .getAttribute("href");

  await page.goto(visit!);
  const main = page.getByRole("main");
  const fact = main.locator("dl > div").filter({ has: page.getByText("Part of the day that suits") });
  await main.getByRole("button", { name: "Cancel", exact: true }).focus();
  await page.keyboard.press("Enter");
  const leave = main.getByRole("button", { name: "Leave a call" });
  await expect(leave).toBeFocused();
  const parts = main.getByRole("group", { name: "Part of the day that suits" });
  await expect(parts.getByRole("radio")).toHaveCount(3);
  expect(await parts.locator("label").allInnerTexts()).toEqual(["Morning", "Afternoon", "Any"]);
  await expect(parts.getByRole("radio", { name: "Any" })).toBeChecked();
  await expect(fact).toHaveCount(0);

  // Fits the phone: the choices above, the buttons full width, no sideways scroll.
  const width = (await main.boundingBox())!.width;
  for (const name of ["Leave a call", "No, thanks"])
    expect((await main.getByRole("button", { name }).boundingBox())!.width).toBeGreaterThan(width * 0.7);
  expect((await parts.boundingBox())!.y).toBeLessThan((await leave.boundingBox())!.y);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // Back from "Leave a call" to the chosen radio, one arrow up to Afternoon, then on to the button.
  await page.keyboard.press("Shift+Tab");
  await expect(parts.getByRole("radio", { name: "Any" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(parts.getByRole("radio", { name: "Afternoon" })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(leave).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(main.getByText(/^Call left in Tasks for /)).toBeVisible();
  // Shown straight away, with no reload.
  await expect(fact).toContainText("Afternoon");

  await page.goto("/tasks?owner=all&due=week");
  const call = page.getByRole("main").getByRole("listitem").filter({ hasText: surname });
  await expect(call).toHaveCount(1);
  await expect(call.getByText("Phone · Afternoon", { exact: true })).toBeVisible();
});
