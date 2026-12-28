import { expect, type Page, test } from "@playwright/test";
import { pageAs, session, unique } from "./people";

// Laura looks at "Mine" while Rocío keeps a task of her own further ahead, so the team has work Laura does not.
test.use({ storageState: session("laura") });

const OPEN = [
  { due: "overdue", label: "Overdue" },
  { due: "today", label: "Today" },
  { due: "week", label: "Next 7 days" },
  { due: "later", label: "Later" },
] as const;

const tabCount = async (page: Page, label: string) =>
  Number(
    await page
      .getByRole("navigation", { name: "Tasks" })
      .getByRole("link", { name: new RegExp(`^${label}`) })
      .locator("span")
      .innerText(),
  );

const countsOf = async (page: Page, owner: "mine" | "all") => {
  await page.goto(`/tasks?owner=${owner}`);
  const counts: Record<string, number> = {};
  for (const tab of OPEN) counts[tab.due] = await tabCount(page, tab.label);
  return counts;
};

test("an empty Mine tab says how many the team has and links to Everyone", async ({ page, browser }) => {
  const rocio = await pageAs(browser, "rocio");
  const far = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
  await rocio.goto("/tasks");
  await rocio.getByRole("button", { name: "New task" }).click();
  const dialog = rocio.getByRole("dialog");
  await dialog.getByLabel("What needs doing").fill(`E2E team task ${unique()}`);
  await dialog.getByLabel("Due").fill(far);
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(rocio.getByText("Task added")).toBeVisible();
  await rocio.context().close();

  const mine = await countsOf(page, "mine");
  const all = await countsOf(page, "all");
  const tab = OPEN.find(({ due }) => mine[due] === 0 && all[due]! > 0)!;
  expect(tab).toBeDefined();
  const n = all[tab.due]!;

  await page.goto(`/tasks?due=${tab.due}&owner=mine`);
  await expect(
    page.getByText(n === 1 ? "The team has 1 task in this tab." : `The team has ${n} tasks in this tab.`),
  ).toBeVisible();
  await page.getByRole("link", { name: "See everyone's tasks" }).click();
  await expect(page).toHaveURL(new RegExp(`/tasks\\?due=${tab.due}&owner=all$`));
  await expect(page.getByRole("link", { name: "Everyone" })).toHaveAttribute("aria-current", "true");
  await expect(
    page.getByRole("navigation", { name: "Tasks" }).getByRole("link", { name: new RegExp(`^${tab.label}`) }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByText(/The team has \d+ tasks? in this tab\./)).toHaveCount(0);
  expect(await tabCount(page, tab.label)).toBe(n);

  // A tab where nobody has anything keeps the plain empty screen.
  const quiet = OPEN.find(({ due }) => all[due] === 0);
  if (quiet) {
    await page.goto(`/tasks?due=${quiet.due}&owner=mine`);
    await expect(page.getByRole("link", { name: "See everyone's tasks" })).toHaveCount(0);
  }
});
