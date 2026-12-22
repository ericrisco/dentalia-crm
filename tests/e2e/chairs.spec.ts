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
