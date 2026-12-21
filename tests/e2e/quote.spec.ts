import { expect, test } from "@playwright/test";
import { pageAs, session, unique } from "./people";

test.use({ storageState: session("rocio") });

test("from the first call to an accepted quote", async ({ page: reception, browser }) => {
  const surname = `Journey${unique()}`;
  const name = `Lola ${surname}`;

  await test.step("reception takes the call", async () => {
    await reception.goto("/leads/new");
    await reception.getByLabel("Name", { exact: true }).fill(name);
    await reception.getByLabel("Phone").fill(`6${Date.now().toString().slice(-8)}`);
    await reception.getByLabel("How did they find you?").selectOption("phone");
    await reception.getByLabel("Interested in").selectOption("implants");
    await reception.getByRole("button", { name: "Add lead" }).click();
    await expect(reception.getByRole("heading", { level: 1, name })).toBeVisible();
  });

  await test.step("and turns the lead into a patient", async () => {
    await reception.getByRole("button", { name: "Log a contact" }).click();
    await reception.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(reception.getByText("Contact logged")).toBeVisible();
    await reception.getByRole("button", { name: "Convert to patient" }).click();
    await reception.getByRole("dialog").getByRole("button", { name: "Convert to patient" }).click();
    await expect(reception).toHaveURL(/\/patients\//);
  });
  const patientUrl = new URL(reception.url()).pathname;

  const dentist = await pageAs(browser, "javier");
  await test.step("the dentist writes the plan", async () => {
    await dentist.goto(`/plans/new?patient=${patientUrl.split("/").pop()}`);
    await dentist.getByLabel("What it is for").fill("Implant on the lower left");
    await dentist.getByLabel("Coordinator").selectOption({ label: "Marta Ferrer" });
    await dentist.getByRole("button", { name: "Start plan" }).click();
    await expect(dentist.getByRole("heading", { level: 1, name: "Implant on the lower left" })).toBeVisible();
    for (const treatment of ["Titanium implant", "Crown on implant"]) {
      await dentist.getByRole("button", { name: "Add treatment" }).first().click();
      const dialog = dentist.getByRole("dialog");
      const option = dialog.getByRole("option", { name: new RegExp(treatment) });
      await dialog.getByLabel("Treatment").selectOption((await option.getAttribute("value"))!);
      await dialog.getByRole("radio", { name: "36" }).check({ force: true });
      await dialog.getByRole("button", { name: "Add treatment" }).click();
      await expect(dialog).toBeHidden();
    }
    await expect(dentist.getByText("€1,570", { exact: true }).first()).toBeVisible();
  });
  const planUrl = new URL(dentist.url()).pathname;

  const coordinator = await pageAs(browser, "marta");
  await test.step("coordination presents it and records what the patient accepts", async () => {
    await coordinator.goto(planUrl);
    await coordinator.getByRole("button", { name: "Present quote" }).click();
    await coordinator.getByRole("dialog").getByRole("button", { name: "Mark as presented" }).click();
    await expect(coordinator.getByText("Quote presented")).toBeVisible();
    await expect(coordinator.getByRole("button", { name: "Add treatment" })).toHaveCount(0);

    await coordinator.getByRole("button", { name: "Record acceptance" }).click();
    const dialog = coordinator.getByRole("dialog");
    await expect(dialog.getByLabel("Who accepts")).toHaveValue(name);
    await dialog.getByRole("checkbox", { name: /Crown on implant/ }).uncheck();
    await dialog.getByRole("button", { name: "Record acceptance" }).click();
    await expect(coordinator.getByText(new RegExp(`Accepted in part on .* by ${name}`))).toBeVisible();
  });

  await test.step("the printed quote is ready for the patient", async () => {
    await coordinator.goto(planUrl.replace("/plans/", "/quote/"));
    await expect(coordinator.getByText(name).first()).toBeVisible();
    await expect(
      coordinator.getByText("Titanium implant").or(coordinator.getByText("Implante de titanio")).first(),
    ).toBeVisible();
  });

  await test.step("and the patient's history tells the whole story", async () => {
    await reception.goto(patientUrl);
    await expect(reception.getByText(/accepted/i).first()).toBeVisible();
    await expect(reception.getByText(/presented/i).first()).toBeVisible();
  });
});
