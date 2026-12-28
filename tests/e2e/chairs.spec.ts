import { expect, type Page, test } from "@playwright/test";
import { session } from "./people";

// Ana changes the order of the rooms of the shared clinic. No other journey signs in as her to look at rooms,
// and she puts the order back at the end.
test.use({ storageState: session("ana") });

const NATURAL = ["Gabinete 1", "Gabinete 2", "Gabinete 3", "Gabinete 10"];
const MOVED = ["Gabinete 1", "Gabinete 2", "Gabinete 10", "Gabinete 3"];
const short = (names: string[]) => names.map((name) => name.split(" · ")[0]!);

const settingsRooms = (page: Page) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: /^Move up: / }) })
    .evaluateAll((items) => items.map((item) => item.querySelector("span")!.firstChild!.textContent!));
// By name: the agenda filter's <label> wraps its <select>, so the label text also holds every option.
const roomOptions = async (page: Page, field: "chair" | "chairId") => {
  const select = page.locator(`select[name="${field}"]`);
  await expect(select).toHaveCount(1);
  return short(await select.locator("option").allInnerTexts()).filter((name) => name.startsWith("Gabinete"));
};
const agendaColumns = async (page: Page) => {
  await page.goto("/agenda?view=chair");
  return short(await page.locator('p[title^="Gabinete"]').allInnerTexts());
};
const dayBefore = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
// Waits for the exact day it clicked and for that day to render: waitForURL(/date=/) returns at once when the
// address already has a date, so the next click went out while the old day was still on screen.
const previousDay = async (page: Page) => {
  const previous = page.getByRole("link", { name: "Previous day" });
  const href = (await previous.getAttribute("href"))!;
  const date = new URL(href, "http://agenda").searchParams.get("date")!;
  await previous.click();
  await expect(page).toHaveURL(href);
  await expect(previous).toHaveAttribute("href", new RegExp(`date=${dayBefore(date)}(&|$)`));
  return date;
};

test("rooms are listed in number order and can be reordered with the keyboard", async ({ page }) => {
  await page.goto("/settings/rooms");
  await expect.poll(async () => short(await settingsRooms(page))).toEqual(NATURAL);
  await expect.poll(() => agendaColumns(page)).toEqual(NATURAL);
  expect(await roomOptions(page, "chair")).toEqual(NATURAL);
  await page.goto("/agenda/new");
  expect(await roomOptions(page, "chairId")).toEqual(NATURAL);
  await page.goto("/");
  await expect
    .poll(async () => short(await page.locator('p[title^="Gabinete"]').allInnerTexts()))
    .toEqual(NATURAL);

  await page.goto("/settings/rooms");
  await expect(page.getByRole("button", { name: "Move up: Gabinete 1 · General" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Move down: Gabinete 10 · Ortodoncia" })).toBeDisabled();
  // Only the keyboard from here on.
  await page.getByRole("button", { name: "Move down: Gabinete 3 · Cirugía" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const up = page.getByRole("button", { name: "Move up: Gabinete 10 · Ortodoncia" });
  await expect(up).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("status").getByText("Gabinete 10 · Ortodoncia is now number 3 in the list"),
  ).toBeVisible();
  await expect.poll(async () => short(await settingsRooms(page))).toEqual(MOVED);
  await expect(up).toBeFocused();
  await expect.poll(() => agendaColumns(page)).toEqual(MOVED);
  expect(await roomOptions(page, "chair")).toEqual(MOVED);

  // Put it back.
  await page.goto("/settings/rooms");
  await page.getByRole("button", { name: "Move up: Gabinete 10 · Ortodoncia" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Move down: Gabinete 10 · Ortodoncia" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect.poll(async () => short(await settingsRooms(page))).toEqual(NATURAL);
  // At the bottom Move down no longer works, so focus goes to Move up of the same room.
  await expect(page.getByRole("button", { name: "Move up: Gabinete 10 · Ortodoncia" })).toBeFocused();
});

// Here, not in agenda.spec.ts: switching a room off must not race with the reorder above, and Ana switches it back on.
test("a room switched off still shows its visits on the agenda", async ({ page }) => {
  const grid = page.getByRole("region", { name: "Agenda by time" });
  const cards = grid.locator('a[href^="/agenda/"]:not([href^="/agenda/new"])');
  const roomCount = grid.locator('div:has(> div > p[title^="Gabinete 3"]) > p');
  const visits = async () => Number((await page.locator("div:has(> h1) + p").innerText()).split(" ")[0]);
  // A recent day on which Gabinete 3 has visits.
  await page.goto("/agenda?view=chair");
  let shown: string | undefined;
  for (let i = 0; i < 14 && (await roomCount.innerText()).startsWith("No"); i++) {
    const date = await previousDay(page);
    if (shown) expect(date, "each turn shows the day before the last one").toBe(dayBefore(shown));
    shown = date;
  }
  const url = page.url();
  const count = await roomCount.innerText();
  expect(count, "Gabinete 3 has no visits on today or the previous 14 days").not.toMatch(/^No/);
  const held = Number(count.split(" ")[0]);
  expect(held).toBeGreaterThan(0);

  const switchRoom = async (on: boolean) => {
    await page.goto("/settings/rooms");
    await page
      .getByRole("listitem")
      .filter({ hasText: "Gabinete 3" })
      .getByRole("button", { name: "Edit" })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("In use").setChecked(on);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
  };
  await switchRoom(false);
  try {
    await page.goto(url);
    await expect(grid.locator('div:has(> p[title^="Gabinete 3"])').getByText("Inactive")).toBeVisible();
    expect(short(await grid.locator('p[title^="Gabinete"]').allInnerTexts()).at(-1)).toBe("Gabinete 3");
    await expect(roomCount).toHaveText(`${held} visit${held === 1 ? "" : "s"}`);
    await expect(cards).toHaveCount(await visits());

    await page.setViewportSize({ width: 390, height: 844 });
    const section = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: /Gabinete 3/ }) });
    await expect(section.getByRole("heading")).toContainText("Inactive");
    await expect(section.getByRole("listitem")).toHaveCount(held);
    await page.setViewportSize({ width: 1440, height: 900 });
  } finally {
    await switchRoom(true);
  }
});
