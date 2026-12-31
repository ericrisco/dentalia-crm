import { expect, type Locator, type Page, test } from "@playwright/test";
import { pageAs, session, unique } from "./people";

test.use({ storageState: session("rocio") });

/** The number in the "not confirmed" line on Today, and the day it links to. */
async function todayLine(page: Page) {
  await page.goto("/");
  const line = page.getByRole("link", {
    name: /visits? tomorrow (is|are) not confirmed|Every visit tomorrow/,
  });
  const text = (await line.textContent()) ?? "";
  const href = (await line.getAttribute("href")) ?? "";
  const day = /date=(\d{4}-\d{2}-\d{2})$/.exec(href)?.[1];
  expect(href, "the line links to the list").toMatch(/^\/agenda\/confirm\?date=\d{4}-\d{2}-\d{2}$/);
  return { line, day: day!, count: Number(/^(\d+)/.exec(text)?.[1] ?? 0) };
}

const rows = (page: Page) => page.getByRole("list", { name: /Visits to confirm/ }).getByRole("listitem");

test("reception confirms tomorrow's visits from Today", async ({ page }) => {
  const surname = `Confirm${unique()}`;
  const phone = `7${Date.now().toString().slice(-8)}`;
  await page.goto("/patients/new");
  await page.getByLabel("First name").fill("Nora");
  await page.getByLabel("Last names").fill(surname);
  await page.getByLabel("Phone").fill(phone);
  await page.getByRole("button", { name: "Create record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Nora ${surname}` })).toBeVisible();
  const patientId = page.url().split("/").pop();

  const { day: tomorrow } = await todayLine(page);
  await page.goto(`/agenda/new?patient=${patientId}&date=${tomorrow}`);
  await page.getByLabel("Professional").selectOption({ label: "Dra. Elena Sanchis" });
  await page.getByText("Next free slots").waitFor();
  await page.getByRole("group", { name: "Next free slots" }).getByRole("button").first().click();
  await expect(page.getByLabel("Date")).toHaveValue(tomorrow);
  const time = await page.getByLabel("Time").inputValue();
  const room = await page.getByLabel("Room").locator("option:checked").textContent();
  await page.getByRole("button", { name: "Book visit" }).click();
  await expect(page.getByText("Booked", { exact: true }).first()).toBeVisible();

  const before = await todayLine(page);
  expect(before.count).toBeGreaterThan(0);
  await before.line.click();
  await expect(page).toHaveURL(`/agenda/confirm?date=${tomorrow}`);
  await expect(page.getByRole("heading", { level: 1, name: /Visits to confirm/ })).toBeVisible();
  await expect(rows(page)).toHaveCount(before.count);
  const row = rows(page).filter({ hasText: surname });
  await expect(row).toContainText(time);
  await expect(row.getByRole("link", { name: `Nora ${surname}` })).toBeVisible();
  await expect(row.getByRole("link", { name: phone })).toHaveAttribute("href", `tel:${phone}`);
  await expect(row).toContainText("Dra. Elena Sanchis");
  await expect(row).toContainText(room!);
  await expect(row).toContainText("Phone");

  // The keyboard goes through name, phone, Confirm and Cancel.
  await row.getByRole("link", { name: `Nora ${surname}` }).focus();
  await page.keyboard.press("Tab");
  await expect(row.getByRole("link", { name: phone })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row.getByRole("button", { name: /^Confirm/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row.getByRole("button", { name: /^Cancel/ })).toBeFocused();

  await row.getByRole("button", { name: /^Confirm/ }).click();
  await expect(page.getByText("Visit confirmed")).toBeVisible();
  await expect(rows(page).filter({ hasText: surname })).toHaveCount(0);
  await expect(rows(page)).toHaveCount(before.count - 1);
  // Focus lands on the next row or on the title, never on the page body.
  await expect(page.locator("body")).not.toBeFocused();
  await expect(page.locator(":focus")).toBeVisible();

  expect((await todayLine(page)).count).toBe(before.count - 1);

  await page.goto(`/agenda/confirm?date=${tomorrow}`);
  await page.getByRole("link", { name: "Next day" }).click();
  await expect(page).not.toHaveURL(`/agenda/confirm?date=${tomorrow}`);
  await expect(page).toHaveURL(/\/agenda\/confirm\?date=\d{4}-\d{2}-\d{2}$/);
  await page.getByRole("link", { name: "Tomorrow", exact: true }).click();
  await expect(page).toHaveURL(`/agenda/confirm?date=${tomorrow}`);
});

test("the Tomorrow button looks chosen only on tomorrow", async ({ page }) => {
  const look = (locator: Locator) =>
    locator.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, weight: Number(style.fontWeight) };
    });
  await page.goto("/agenda/confirm");
  const tomorrow = page.getByRole("link", { name: "Tomorrow", exact: true });
  const show = page.getByRole("button", { name: "Show" });
  await expect(tomorrow).toHaveAttribute("aria-current", "date");
  const chosen = await look(tomorrow);
  const plain = await look(show);
  expect(chosen.background, "filled, not like Show").not.toBe(plain.background);
  expect(chosen.weight, "bolder, a sign that is not colour").toBeGreaterThanOrEqual(600);

  const url = page.url();
  await page.getByRole("link", { name: "Next day" }).click();
  await expect(page).not.toHaveURL(url);
  await expect(tomorrow).not.toHaveAttribute("aria-current");
  // The link is reused and Button has transition-colors: wait for the colour to settle.
  const showLook = await look(show);
  await expect.poll(() => look(tomorrow)).toEqual(showLook);

  await tomorrow.click();
  await expect(page).toHaveURL(/\/agenda\/confirm\?date=\d{4}-\d{2}-\d{2}$/);
  await expect(tomorrow).toHaveAttribute("aria-current", "date");
  expect((await look(tomorrow)).weight).toBeGreaterThanOrEqual(600);
});

test("'Today' opens the list of today and is marked there", async ({ page }) => {
  const { day: tomorrow } = await todayLine(page);
  // The main navigation has its own "Today" link.
  const todayLink = page.getByRole("main").getByRole("link", { name: "Today", exact: true });
  const tomorrowLink = page.getByRole("main").getByRole("link", { name: "Tomorrow", exact: true });
  await page.goto(`/agenda/confirm?date=${tomorrow}`);
  await expect(tomorrowLink).toHaveAttribute("aria-current", "date");
  await expect(todayLink).not.toHaveAttribute("aria-current");

  // Today is the day before tomorrow in the clinic time zone, whatever the browser says.
  await page.getByRole("link", { name: "Previous day" }).click();
  await expect(page).not.toHaveURL(`/agenda/confirm?date=${tomorrow}`);
  await expect(page).toHaveURL(/\/agenda\/confirm\?date=\d{4}-\d{2}-\d{2}$/);
  const todayUrl = page.url();

  await page.goto(`/agenda/confirm?date=${tomorrow}`);
  await todayLink.click();
  await expect(page).toHaveURL(todayUrl);
  await expect(todayLink).toHaveAttribute("aria-current", "date");
  await expect(tomorrowLink).not.toHaveAttribute("aria-current");
  await expect(page.getByRole("heading", { level: 1, name: /Visits to confirm/ })).toBeVisible();
});

test("the visiting dentist sees only their own visits, without buttons", async ({ browser }) => {
  const page = await pageAs(browser, "tomas");
  const { line, day, count } = await todayLine(page);
  await line.click();
  await expect(page).toHaveURL(`/agenda/confirm?date=${day}`);
  await expect(page.getByRole("button", { name: /^Confirm|^Cancel/ })).toHaveCount(0);
  if (count === 0) {
    await expect(page.getByText(/No visits waiting for confirmation on/)).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("link", { name: "Open that day in the agenda" }),
    ).toHaveAttribute("href", `/agenda?date=${day}`);
  } else {
    await expect(rows(page)).toHaveCount(count);
    for (const row of await rows(page).all()) await expect(row).toContainText("Dr. Tomás Rueda");
  }
});

test("the list fits a phone with large buttons", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { line } = await todayLine(page);
  await line.click();
  await expect(page.getByRole("heading", { level: 1, name: /Visits to confirm/ })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Today", exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  for (const button of await page.getByRole("button", { name: /^Confirm|^Cancel/ }).all())
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("the data protection officer cannot open the list", async ({ browser }) => {
  const page = await pageAs(browser, "pilar");
  await page.goto("/");
  await expect(page.locator('a[href^="/agenda/confirm"]')).toHaveCount(0);
  await page.goto("/agenda/confirm");
  await expect(
    page.getByRole("heading", { level: 1, name: "You do not have access to this screen" }),
  ).toBeVisible();
});

/** A new patient with a visit on each of `days`, booked with the first free slot. */
async function patientWithVisits(page: Page, first: string, days: string[]) {
  const surname = `Rebook${unique()}`;
  await page.goto("/patients/new");
  await page.getByLabel("First name").fill(first);
  await page.getByLabel("Last names").fill(surname);
  await page.getByLabel("Phone").fill(`7${Date.now().toString().slice(-8)}`);
  await page.getByRole("button", { name: "Create record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${first} ${surname}` })).toBeVisible();
  const patientId = page.url().split("/").pop();
  for (const day of days) {
    await page.goto(`/agenda/new?patient=${patientId}&date=${day}`);
    await page.getByLabel("Professional").selectOption({ label: "Dra. Elena Sanchis" });
    await page.getByText("Next free slots").waitFor();
    await page.getByRole("group", { name: "Next free slots" }).getByRole("button").first().click();
    await expect(page.getByLabel("Date")).toHaveValue(day);
    await page.getByRole("button", { name: "Book visit" }).click();
    await expect(page).toHaveURL(`/agenda?date=${day}`);
  }
  return `${first} ${surname}`;
}

/** Tabs from the person's name to the Cancel button of their row, as a keyboard user would. */
async function tabToCancel(page: Page, name: string) {
  const row = rows(page).filter({ hasText: name });
  await row.getByRole("link", { name }).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  await expect(row.getByRole("button", { name: `Cancel the visit of ${name}` })).toBeFocused();
}

test("a cancel on the list offers a call, and focus moves on after it", async ({ page }) => {
  const { day: tomorrow } = await todayLine(page);
  const name = await patientWithVisits(page, "Iker", [tomorrow]);
  await page.goto(`/agenda/confirm?date=${tomorrow}`);
  const main = page.getByRole("main");
  await tabToCancel(page, name);
  await page.keyboard.press("Enter");

  await expect(page.getByText("Visit cancelled", { exact: true })).toBeVisible();
  await expect(rows(page).filter({ hasText: name })).toHaveCount(0);
  await expect(main.getByText(`Visit of ${name} cancelled. Leave a call to give a new date?`)).toBeVisible();
  const leave = main.getByRole("button", { name: "Leave a call" });
  await expect(leave).toBeFocused();
  // The question sits above the list, not inside it.
  await expect(rows(page).getByRole("button", { name: "Leave a call" })).toHaveCount(0);
  const parts = main.getByRole("group", { name: "Part of the day that suits" });
  expect(await parts.locator("label").allInnerTexts()).toEqual(["Morning", "Afternoon", "Any"]);
  await expect(parts.getByRole("radio", { name: "Any" })).toBeChecked();

  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Call left in Tasks for /)).toBeVisible();
  await expect(leave).toHaveCount(0);
  await expect(page.locator("body")).not.toBeFocused();
  const focusedOnRowOrTitle = await page.evaluate(() => {
    const focused = document.activeElement;
    return (
      focused?.id === "confirm-title" || Boolean(focused?.closest("ul[aria-labelledby=confirm-title] li"))
    );
  });
  expect(focusedOnRowOrTitle, "focus is on the next row or on the title").toBe(true);

  await page.goto("/tasks?owner=all&due=week");
  const call = page.getByRole("main").getByRole("listitem").filter({ hasText: name });
  await expect(call).toHaveCount(1);
  await expect(call).toContainText("Llamar para dar otra cita");
  await expect(call.getByText("Phone · Any", { exact: true })).toBeVisible();
});

test("a cancel on the list does not offer a call to someone booked again", async ({ page }) => {
  const { day: tomorrow } = await todayLine(page);
  const later = new Date(`${tomorrow}T12:00:00Z`);
  later.setUTCDate(later.getUTCDate() + 7);
  const name = await patientWithVisits(page, "Lucía", [tomorrow, later.toISOString().slice(0, 10)]);
  await page.goto(`/agenda/confirm?date=${tomorrow}`);
  await tabToCancel(page, name);
  await page.keyboard.press("Enter");

  await expect(page.getByText("Visit cancelled", { exact: true })).toBeVisible();
  await expect(rows(page).filter({ hasText: name })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button", { name: "Leave a call" })).toHaveCount(0);
  await expect(page.locator("body")).not.toBeFocused();
});

test("a cancel on the list can say why, on a phone too", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { day: tomorrow } = await todayLine(page);
  const name = await patientWithVisits(page, "Xoan", [tomorrow]);
  await page.goto(`/agenda/confirm?date=${tomorrow}`);
  const row = rows(page).filter({ hasText: name });
  const patient = (await row.getByRole("link", { name }).getAttribute("href"))!;
  const reason = row.locator('select[name="reason"]');
  await expect(reason).toHaveCount(1);
  await expect(
    row.getByRole("combobox", { name: `Reason for cancelling the visit of ${name} (optional)` }),
  ).toHaveValue("");
  await expect(reason.locator("option:checked")).toHaveText("Reason (optional)");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  expect((await reason.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await reason.selectOption({ label: "Work" });
  await row.getByRole("button", { name: `Cancel the visit of ${name}` }).click();
  await expect(page.getByText("Visit cancelled", { exact: true })).toBeVisible();
  await expect(rows(page).filter({ hasText: name })).toHaveCount(0);
  await expect(
    page.getByRole("main").getByText(`Visit of ${name} cancelled. Leave a call to give a new date?`),
  ).toBeVisible();

  await page.goto(patient);
  await expect(page.getByRole("main").getByText(/: cancelled \(work\)$/)).toHaveCount(1);
});
