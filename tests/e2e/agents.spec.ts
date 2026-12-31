import { expect, test } from "@playwright/test";
import { pageAs, session, unique } from "./people";

test.use({ storageState: session("ana") });

test("an AI agent proposes a task and a person approves it", async ({ page, request, browser }) => {
  const title = `Call about the crown ${unique()}`;
  // Just past the "Later" threshold, so it sorts before the seeded later calls and stays on page 1.
  const dueOn = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "Create token" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What it is for").fill("E2E agent");
  await dialog.getByRole("checkbox", { name: /Propose tasks/ }).check();
  await dialog.getByRole("button", { name: "Create token" }).click();
  const token = await dialog.getByText(/^dcrm_/).innerText();

  const answer = await request.post("/mcp", {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json, text/event-stream" },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "create_task", arguments: { title, due_on: dueOn } },
    },
  });
  expect((await answer.json()).result.structuredContent.status).toBe("pending_approval");

  const coordinator = await pageAs(browser, "marta");
  await coordinator.goto("/drafts");
  const card = coordinator.getByRole("listitem").filter({ hasText: title });
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(coordinator.getByText("Approved and applied")).toBeVisible();
  await coordinator.goto("/tasks?owner=all&due=later");
  await expect(coordinator.getByText(title)).toBeVisible();
});
