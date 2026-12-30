import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { type Database, t } from "@/server/db";
import { pgError } from "@/server/errors";
import { bookAppointment, setAppointmentStatus } from "@/server/modules/agenda";
import { planBoard, quotesWaitingCount } from "@/server/modules/boards";
import { headline } from "@/server/modules/kpis";
import { saveProcedure, setPrice } from "@/server/modules/catalogue";
import { createPatient, listPatients } from "@/server/modules/patients";
import { saveRecall } from "@/server/modules/recall";
import { exportPatient } from "@/server/modules/records";
import { approveDraft, proposeDraft } from "@/server/modules/drafts";
import { completeTask, createTask, postponeTask } from "@/server/modules/tasks";
import { createToken } from "@/server/modules/tokens";
import {
  acceptPlan,
  activateAlternative,
  addAlternative,
  addFinancing,
  cancelPayment,
  createNewVersion,
  createPlan,
  getPlan,
  movePlan,
  presentPlan,
  recordPayment,
  removeLine,
  saveLine,
  savePhase,
  saveSchedule,
  schedulePerPhase,
  setFinancingStatus,
  setLineDone,
} from "@/server/modules/plans";
import { at, makeCadence, makeCatalogue, makeTeam, testDatabase } from "../support/db";
import { refuses } from "../support/expect";

let db: Database;
let team: Awaited<ReturnType<typeof makeTeam>>;
let catalogue: Awaited<ReturnType<typeof makeCatalogue>>;
let counter = 0;

beforeAll(async () => {
  db = await testDatabase();
  team = await makeTeam(db);
  catalogue = await makeCatalogue(db, team.clinic);
  await makeCadence(db, team.clinic, "quote_presented", [2, 7]);
});

async function draft() {
  const patient = await createPatient(team.receptionist, {
    firstName: "Plan",
    lastName: `Patient ${++counter}`,
  });
  const plan = await createPlan(team.dentist, {
    patientId: patient.id,
    title: "Rehabilitation",
    dentistId: team.dentist.actor.userId!,
  });
  const load = () => getPlan(team.dentist, plan.id);
  const phaseId = (await load()).version.alternatives[0]!.phases[0]!.id;
  const line = (procedure: keyof typeof catalogue, extra: Partial<Parameters<typeof saveLine>[3]> = {}) =>
    saveLine(team.dentist, plan.id, null, {
      phaseId,
      procedureId: catalogue[procedure].id,
      priceListId: catalogue.list.id,
      ...extra,
    });
  return { patient, plan, load, phaseId, line };
}

async function presented() {
  const d = await draft();
  await d.line("implant", { tooth: 36 });
  await d.line("filling", { tooth: 16, surfaces: ["M", "O"] });
  await presentPlan(team.coordinator, d.plan.id, {});
  const { version } = await d.load();
  const alternative = version.alternatives[0]!;
  const lines = alternative.phases.flatMap((p) => p.lines);
  const accept = (lineIds = lines.map((l) => l.id)) =>
    acceptPlan(team.coordinator, d.plan.id, {
      alternativeId: alternative.id,
      lineIds,
      evidence: "signature_on_paper",
      channel: "in_person",
      signerName: "Plan Patient",
    });
  return { ...d, version, alternative, lines, accept };
}

describe("drafting", () => {
  it("computes totals on the server from the price list, discount and insurer part", async () => {
    const d = await draft();
    await d.line("implant", { tooth: 36, discount: "10" });
    await d.line("filling", { tooth: 16, surfaces: ["O"], quantity: 2, insurerPays: "50,00" });
    await d.line("whitening");
    const { plan, version } = await d.load();
    expect(version.alternatives[0]!.totals).toEqual({
      grossCents: 166_000,
      discountCents: 12_000,
      insurerCents: 5000,
      patientCents: 149_000,
      taxableCents: 30_000,
    });
    expect(plan.totalCents).toBe(149_000);
  });

  it("refuses impossible anatomy and money", async () => {
    const d = await draft();
    await refuses(d.line("implant", { tooth: 19 }), "tooth_invalid");
    await refuses(d.line("implant"), "tooth_required");
    await refuses(d.line("cleaning", { tooth: 11 }), "tooth_not_applicable");
    await refuses(d.line("filling", { tooth: 16, surfaces: ["I"] }), "surface_invalid");
    await refuses(d.line("implant", { tooth: 36, insurerPays: "1300" }), "insurer_exceeds_total");
    const insert = db.insert(t.planLines).values({
      clinicId: team.clinic.id,
      phaseId: d.phaseId,
      position: 9,
      procedureId: catalogue.implant.id,
      code: "X",
      nameEn: "x",
      nameEs: "x",
      unit: "tooth",
      vatRegime: "exempt_health",
      tooth: 99,
      unitPriceCents: 1,
      totalCents: 1,
    });
    expect(
      pgError(
        await insert.then(
          () => null,
          (e: unknown) => e,
        ),
      )?.constraint,
    ).toBe("plan_lines_fdi_ck");
  });

  it("uses the active alternative as the amount of the plan", async () => {
    const d = await draft();
    await d.line("implant", { tooth: 36 });
    const b = await addAlternative(team.dentist, d.plan.id, "Filling only");
    const phaseB = (await d.load()).version.alternatives.find((a) => a.id === b.id)!.phases[0]!.id;
    await saveLine(team.dentist, d.plan.id, null, {
      phaseId: phaseB,
      procedureId: catalogue.filling.id,
      priceListId: catalogue.list.id,
      tooth: "36",
      surfaces: "O",
    });
    expect((await d.load()).plan.totalCents).toBe(120_000);
    await activateAlternative(team.dentist, d.plan.id, b.id);
    expect((await d.load()).plan.totalCents).toBe(8000);
  });
});

describe("a presented quote", () => {
  it("is frozen, in the application and in the database", async () => {
    const { plan, lines, phaseId, version, load } = await presented();
    await refuses(removeLine(team.dentist, plan.id, lines[0]!.id), "plan_not_draft");
    const attempts = [
      sql`update plan_lines set unit_price_cents = 1 where id = ${lines[0]!.id}`,
      sql`delete from plan_lines where id = ${lines[0]!.id}`,
      sql`update plan_phases set name = 'x' where id = ${phaseId}`,
      sql`update plan_versions set valid_until = '2030-01-01' where id = ${version.id}`,
      sql`update plan_versions set status = 'draft' where id = ${version.id}`,
    ];
    for (const attempt of attempts)
      expect(
        pgError(
          await db.execute(attempt).then(
            () => null,
            (e: unknown) => e,
          ),
        )?.code,
      ).toBe("23001");
    await saveProcedure(team.manager, catalogue.implant.id, {
      ...catalogue.implant,
      nameEn: "Renamed implant",
    });
    await setPrice(team.manager, catalogue.list.id, { procedureId: catalogue.implant.id, price: 999_900 });
    expect((await load()).version.alternatives[0]!.phases[0]!.lines[0]).toMatchObject({
      nameEn: "Implant",
      unitPriceCents: 120_000,
    });
    await saveProcedure(team.manager, catalogue.implant.id, catalogue.implant);
    await setPrice(team.manager, catalogue.list.id, { procedureId: catalogue.implant.id, price: 120_000 });
  });

  it("starts the follow-up cadence and shows the first date on the card", async () => {
    const { plan, load } = await presented();
    const tasks = await db.select().from(t.tasks).where(eq(t.tasks.planId, plan.id));
    expect(tasks.map((task) => task.dueOn).sort()).toEqual(["2026-01-16", "2026-01-21"]);
    expect((await load()).plan).toMatchObject({
      stage: "presented",
      nextFollowupOn: "2026-01-16",
      presenterId: team.coordinator.actor.userId,
    });
  });

  it("moves the date on the card when a follow-up call is postponed", async () => {
    const { plan, load } = await presented();
    const [first] = await db
      .select()
      .from(t.tasks)
      .where(and(eq(t.tasks.planId, plan.id), eq(t.tasks.dueOn, "2026-01-16")));
    await postponeTask(team.coordinator, first!.id, "2026-01-30");
    expect((await load()).plan.nextFollowupOn).toBe("2026-01-21");
    const audit = await db
      .select()
      .from(t.auditLog)
      .where(and(eq(t.auditLog.action, "task.postponed"), eq(t.auditLog.entityId, first!.id)));
    expect(audit.map((row) => row.changes)).toEqual([{ dueOn: { from: "2026-01-16", to: "2026-01-30" } }]);
    const [second] = await db
      .select()
      .from(t.tasks)
      .where(and(eq(t.tasks.planId, plan.id), eq(t.tasks.dueOn, "2026-01-21")));
    await completeTask(team.coordinator, second!.id, null);
    await postponeTask(team.coordinator, first!.id, "2026-02-04");
    expect((await load()).plan.nextFollowupOn).toBe("2026-02-04");
  });

  it("leaves the card alone when the postponed call is of an accepted quote or of no quote", async () => {
    const { plan, load, accept } = await presented();
    const loose = await createTask(team.coordinator, { title: "Call back", dueOn: "2026-01-15" });
    await postponeTask(team.coordinator, loose.id, "2026-01-20");
    expect((await load()).plan.nextFollowupOn).toBe("2026-01-16");
    await accept();
    const call = await createTask(team.coordinator, {
      title: "Call about the visit",
      dueOn: "2026-02-01",
      planId: plan.id,
    });
    await postponeTask(team.coordinator, call.id, "2026-02-10");
    expect((await load()).plan).toMatchObject({ stage: "accepted", nextFollowupOn: null });
  });

  it("moves the date on the card when a follow-up call is created earlier than the open ones", async () => {
    const { plan, load, accept } = await presented();
    await createTask(team.coordinator, { title: "Call", dueOn: "2026-01-15", planId: plan.id });
    expect((await load()).plan.nextFollowupOn).toBe("2026-01-15");
    await createTask(team.coordinator, { title: "Call again", dueOn: "2026-02-01", planId: plan.id });
    expect((await load()).plan.nextFollowupOn).toBe("2026-01-15");
    const loose = await createTask(team.coordinator, { title: "Call back", dueOn: "2026-01-10" });
    expect(loose).toMatchObject({ title: "Call back", dueOn: "2026-01-10", planId: null });
    expect((await load()).plan.nextFollowupOn).toBe("2026-01-15");
    await accept();
    await createTask(team.coordinator, {
      title: "Call about the visit",
      dueOn: "2026-01-12",
      planId: plan.id,
    });
    expect((await load()).plan).toMatchObject({ stage: "accepted", nextFollowupOn: null });
  });

  it("moves the date on the card when an agent's call draft for the quote is approved", async () => {
    const { plan, load } = await presented();
    const { id } = await createToken(team.owner, { name: "Agent", scopes: ["tasks:write"] });
    const agent = {
      ...team.owner,
      actor: {
        ...team.owner.actor,
        type: "agent" as const,
        token: { id, name: "Agent", scopes: ["tasks:write"] as const },
      },
    };
    const draft = await proposeDraft(agent, "task", "Call about the quote", {
      title: "Call about the quote",
      dueOn: "2026-01-14",
      planId: plan.id,
    });
    expect((await load()).plan.nextFollowupOn).toBe("2026-01-16");
    await approveDraft(team.coordinator, draft.id);
    expect((await load()).plan.nextFollowupOn).toBe("2026-01-14");
  });

  it("moves follow-ups that land on a weekend to Monday when the clinic skips weekends", async () => {
    const other = await makeTeam(db);
    const prices = await makeCatalogue(db, other.clinic);
    await makeCadence(db, other.clinic, "quote_presented", [2, 3], true);
    const patient = await createPatient(other.receptionist, { firstName: "Weekend", lastName: "Patient" });
    const plan = await createPlan(other.dentist, {
      patientId: patient.id,
      title: "Filling",
      dentistId: other.dentist.actor.userId!,
    });
    const phaseId = (await getPlan(other.dentist, plan.id)).version.alternatives[0]!.phases[0]!.id;
    await saveLine(other.dentist, plan.id, null, {
      phaseId,
      procedureId: prices.filling.id,
      priceListId: prices.list.id,
      tooth: 16,
      surfaces: ["O"],
    });
    // Thursday 2026-01-15: D2 is a Saturday and D3 a Sunday.
    await presentPlan(at(other.coordinator, "2026-01-15T09:00:00Z"), plan.id, {});
    const tasks = await db.select().from(t.tasks).where(eq(t.tasks.planId, plan.id));
    expect(tasks.map((task) => task.dueOn)).toEqual(["2026-01-19", "2026-01-19"]);
    const weekend = await db
      .select()
      .from(t.tasks)
      .where(and(eq(t.tasks.planId, plan.id), sql`extract(isodow from ${t.tasks.dueOn}) >= 6`));
    expect(weekend).toEqual([]);
  });

  it("adds the open quote and the last visit to the patient list", async () => {
    const { plan, patient, line } = await draft();
    await line("filling", { tooth: 16, surfaces: ["O"] });
    await presentPlan(team.coordinator, plan.id, {});
    const visit = await bookAppointment(team.receptionist, {
      patientId: patient.id,
      type: "treatment",
      chairId: team.chair.id,
      professionalId: team.dentist.actor.userId!,
      day: "2026-01-14",
      time: "09:30",
      durationMinutes: 30,
    });
    await setAppointmentStatus(
      at(team.receptionist, "2026-01-14T09:00:00Z"),
      visit.appointment.id,
      "attended",
    );
    const { rows } = await listPatients(team.coordinator, { q: patient.lastName, page: 1 });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.lastVisitAt).toEqual(visit.appointment.startsAt);
    expect(rows[0]!.openPlanCents).toBeGreaterThan(0);
  });

  it("cannot be presented while empty", async () =>
    refuses(presentPlan(team.coordinator, (await draft()).plan.id, {}), "plan_empty"));

  it("cannot be rejected without a reason or expired before its date", async () => {
    const { plan, load } = await presented();
    await refuses(movePlan(team.coordinator, plan.id, { stage: "rejected" }), "reason_required");
    await refuses(movePlan(team.coordinator, plan.id, { stage: "expired" }), "quote_still_valid");
    await refuses(movePlan(team.coordinator, plan.id, { stage: "in_treatment" }), "move_not_allowed");
    await movePlan(team.coordinator, plan.id, { stage: "rejected", lostReason: "price" });
    expect((await load()).plan).toMatchObject({
      stage: "rejected",
      lostReason: "price",
      nextFollowupOn: null,
    });
    expect(await db.$count(t.tasks, and(eq(t.tasks.planId, plan.id), eq(t.tasks.status, "open")))).toBe(0);
  });
});

describe("acceptance", () => {
  it("records evidence, cancels follow-ups and allows only some lines", async () => {
    const { plan, lines, accept, load } = await presented();
    await refuses(accept([]), "nothing_accepted");
    await accept([lines[0]!.id]);
    const detail = await load();
    expect(detail.plan).toMatchObject({ stage: "accepted", acceptedCents: 120_000, totalCents: 128_000 });
    expect(detail.acceptances[0]!.acceptance).toMatchObject({
      isPartial: true,
      evidence: "signature_on_paper",
      signerName: "Plan Patient",
    });
    expect(detail.version.alternatives[0]!.phases[0]!.lines.map((l) => l.decision)).toEqual([
      "accepted",
      "declined",
    ]);
    expect(await db.$count(t.tasks, and(eq(t.tasks.planId, plan.id), eq(t.tasks.status, "open")))).toBe(0);
    await refuses(accept(), "plan_not_presented");
  });

  it("never changes the accepted version: an edit becomes a new one", async () => {
    const { plan, accept, load, lines } = await presented();
    await accept();
    await setLineDone(team.dentist, plan.id, lines[0]!.id, true);
    const second = await createNewVersion(team.dentist, plan.id);
    await refuses(createNewVersion(team.dentist, plan.id), "plan_has_draft");
    const copy = (await getPlan(team.dentist, plan.id, 2)).version.alternatives[0]!.phases[0]!;
    await removeLine(team.dentist, plan.id, copy.lines[1]!.id);
    expect((await getPlan(team.dentist, plan.id, 1)).version.alternatives[0]!.totals.patientCents).toBe(
      128_000,
    );
    await presentPlan(team.coordinator, plan.id, {});
    expect((await load()).plan).toMatchObject({ stage: "in_treatment", acceptedCents: 128_000 });
    await acceptPlan(team.coordinator, plan.id, {
      alternativeId: (await getPlan(team.dentist, plan.id, 2)).version.alternatives[0]!.id,
      lineIds: copy.lines[0]!.id,
      evidence: "email_reply",
      channel: "email",
      signerName: "Plan Patient",
    });
    const detail = await load();
    expect(detail.plan).toMatchObject({ stage: "in_treatment", acceptedCents: 120_000 });
    expect(detail.version.id).toBe(second.id);
    expect(detail.doneCents).toBe(120_000);
  });

  it("keeps work done on the version in force while a new version waits", async () => {
    const d = await draft();
    await d.line("implant", { tooth: 36 });
    await d.line("cleaning");
    await presentPlan(team.coordinator, d.plan.id, {});
    const first = (await d.load()).version.alternatives[0]!;
    const [implant, cleaning] = first.phases.flatMap((p) => p.lines);
    await acceptPlan(team.coordinator, d.plan.id, {
      alternativeId: first.id,
      lineIds: [implant!.id, cleaning!.id],
      evidence: "signature_on_paper",
      channel: "in_person",
      signerName: "Plan Patient",
    });
    await createNewVersion(team.dentist, d.plan.id);
    const phaseId = (await getPlan(team.dentist, d.plan.id, 2)).version.alternatives[0]!.phases[0]!.id;
    await saveLine(team.dentist, d.plan.id, null, {
      phaseId,
      procedureId: catalogue.whitening.id,
      priceListId: catalogue.list.id,
    });
    const doneAt = "2031-03-10T10:00:00Z";
    const march = { from: "2031-03-01", to: "2031-03-31" };
    const copyOf = async (code: string) =>
      (await getPlan(team.dentist, d.plan.id, 2)).version.alternatives[0]!.phases.flatMap(
        (p) => p.lines,
      ).find((l) => l.code === code)!;

    await setLineDone(at(team.dentist, doneAt), d.plan.id, implant!.id, true);
    expect(await copyOf(implant!.code)).toMatchObject({ doneAt: new Date(doneAt) });
    await setLineDone(team.dentist, d.plan.id, implant!.id, false);
    expect(await copyOf(implant!.code)).toMatchObject({ doneAt: null, doneBy: null });
    await setLineDone(at(team.dentist, doneAt), d.plan.id, implant!.id, true);
    expect((await headline(team.manager, march)).producedCents).toBe(implant!.totalCents);

    await presentPlan(team.coordinator, d.plan.id, {});
    const second = (await getPlan(team.dentist, d.plan.id, 2)).version.alternatives[0]!;
    await acceptPlan(team.coordinator, d.plan.id, {
      alternativeId: second.id,
      lineIds: second.phases.flatMap((p) => p.lines).map((l) => l.id),
      evidence: "email_reply",
      channel: "email",
      signerName: "Plan Patient",
    });
    expect(await copyOf(implant!.code)).toMatchObject({
      doneAt: new Date(doneAt),
      doneBy: team.dentist.actor.userId,
      decision: "accepted",
    });
    expect((await d.load()).doneCents).toBe(implant!.totalCents);
    expect((await headline(team.manager, march)).producedCents).toBe(implant!.totalCents);
  });

  it("copies done work only to the waiting versions of the same plan", async () => {
    const { plan, accept, lines } = await presented();
    await accept();
    await createNewVersion(team.dentist, plan.id);
    await presentPlan(team.coordinator, plan.id, {});
    await createNewVersion(team.dentist, plan.id);
    await presentPlan(team.coordinator, plan.id, {});
    const other = await presented();
    await other.accept();
    await createNewVersion(team.dentist, other.plan.id);

    await setLineDone(team.dentist, plan.id, lines[0]!.id, true);
    const linesOf = async (planId: string, version: number) =>
      (await getPlan(team.dentist, planId, version)).version.alternatives[0]!.phases.flatMap((p) => p.lines);
    const [second, third, otherDraft] = await Promise.all([
      linesOf(plan.id, 2),
      linesOf(plan.id, 3),
      linesOf(other.plan.id, 2),
    ]);
    expect((await getPlan(team.dentist, plan.id, 2)).version.status).toBe("superseded");
    expect(second.map((l) => l.doneAt)).toEqual([null, null]);
    expect(third.map((l) => Boolean(l.doneAt))).toEqual([true, false]);
    expect(otherDraft.map((l) => l.doneAt)).toEqual([null, null]);
    expect(third.map((l) => l.originLineId)).toEqual(lines.map((l) => l.id));
    expect(second.map((l) => l.originLineId)).toEqual(lines.map((l) => l.id));
  });
});

describe("treatment and money", () => {
  it("starts with the first line done, sets the recall and finishes when everything is done", async () => {
    const { plan, lines, accept, load } = await presented();
    await accept();
    await refuses(movePlan(team.coordinator, plan.id, { stage: "finished" }), "move_not_allowed");
    await refuses(setLineDone(team.receptionist, plan.id, lines[0]!.id, true), "forbidden");
    await setLineDone(team.dentist, plan.id, lines[0]!.id, true);
    expect((await load()).plan.stage).toBe("in_treatment");
    await refuses(movePlan(team.coordinator, plan.id, { stage: "finished" }), "plan_lines_pending");
    await setLineDone(team.dentist, plan.id, lines[1]!.id, true);
    await movePlan(team.coordinator, plan.id, { stage: "finished" });
    expect((await load()).plan.stage).toBe("finished");
    await refuses(setLineDone(team.dentist, plan.id, lines[1]!.id, false), "plan_locked");
  });

  it("creates the next recall when a hygiene act is done", async () => {
    const d = await draft();
    await d.line("cleaning");
    await presentPlan(team.coordinator, d.plan.id, {});
    const alternative = (await d.load()).version.alternatives[0]!;
    const lineId = alternative.phases[0]!.lines[0]!.id;
    await acceptPlan(team.coordinator, d.plan.id, {
      alternativeId: alternative.id,
      lineIds: lineId,
      evidence: "deposit_paid",
      channel: "in_person",
      signerName: "P",
    });
    await setLineDone(team.hygienist, d.plan.id, lineId, true);
    const [recall] = await db
      .select()
      .from(t.recallSchedules)
      .where(eq(t.recallSchedules.patientId, d.patient.id));
    expect(recall).toMatchObject({ type: "hygiene", dueOn: "2026-07-14", lastVisitOn: "2026-01-14" });
  });

  async function doneCleaning() {
    const d = await draft();
    await d.line("cleaning");
    await presentPlan(team.coordinator, d.plan.id, {});
    const alternative = (await d.load()).version.alternatives[0]!;
    const lineId = alternative.phases[0]!.lines[0]!.id;
    const done = async () => {
      await acceptPlan(team.coordinator, d.plan.id, {
        alternativeId: alternative.id,
        lineIds: lineId,
        evidence: "deposit_paid",
        channel: "in_person",
        signerName: "P",
      });
      await setLineDone(team.hygienist, d.plan.id, lineId, true);
    };
    const recalls = (patientId = d.patient.id) =>
      db
        .select()
        .from(t.recallSchedules)
        .where(eq(t.recallSchedules.patientId, patientId))
        .orderBy(t.recallSchedules.type);
    return { patient: d.patient, done, recalls };
  }

  it("keeps the patient's own recall interval when a hygiene act is done", async () => {
    const d = await doneCleaning();
    const other = await doneCleaning();
    await saveRecall(team.hygienist, d.patient.id, {
      type: "hygiene",
      intervalMonths: 3,
      dueOn: "2026-02-01",
    });
    await saveRecall(team.hygienist, d.patient.id, {
      type: "perio_maintenance",
      intervalMonths: 4,
      dueOn: "2026-03-01",
    });
    await saveRecall(team.hygienist, other.patient.id, {
      type: "hygiene",
      intervalMonths: 9,
      dueOn: "2026-05-01",
    });
    await d.done();
    expect(await d.recalls()).toMatchObject([
      { type: "hygiene", intervalMonths: 3, dueOn: "2026-04-14", lastVisitOn: "2026-01-14", isActive: true },
      { type: "perio_maintenance", intervalMonths: 4, dueOn: "2026-03-01", lastVisitOn: null },
    ]);
    expect(await other.recalls()).toMatchObject([
      { type: "hygiene", intervalMonths: 9, dueOn: "2026-05-01", lastVisitOn: null },
    ]);
  });

  it("reactivates an inactive recall on its own interval when a hygiene act is done", async () => {
    const d = await doneCleaning();
    await saveRecall(team.hygienist, d.patient.id, {
      type: "hygiene",
      intervalMonths: 12,
      dueOn: "2026-02-01",
      isActive: false,
    });
    await d.done();
    expect(await d.recalls()).toMatchObject([
      { type: "hygiene", intervalMonths: 12, dueOn: "2027-01-14", lastVisitOn: "2026-01-14", isActive: true },
    ]);
  });

  it("ties the payment schedule to the accepted amount", async () => {
    const { plan, accept, load, version } = await presented();
    await refuses(
      saveSchedule(team.coordinator, plan.id, {
        items: [{ label: "All", amount: 128_000, dueOn: "2026-02-01" }],
      }),
      "plan_not_presented",
    );
    await accept();
    await refuses(
      saveSchedule(team.coordinator, plan.id, {
        items: [{ label: "Part", amount: 100, dueOn: "2026-02-01" }],
      }),
      "schedule_mismatch",
    );
    await schedulePerPhase(team.coordinator, plan.id);
    expect((await load()).schedule).toMatchObject([
      { amountCents: 128_000, dueOn: "2026-01-14", phaseId: version.alternatives[0]!.phases[0]!.id },
    ]);
  });

  it("schedules one payment per phase from the accepted version while a new one is drafted", async () => {
    const { plan, accept, load, version } = await presented();
    await accept();
    await createNewVersion(team.dentist, plan.id);
    await schedulePerPhase(team.coordinator, plan.id);
    const expected = [
      { amountCents: 128_000, dueOn: "2026-01-14", phaseId: version.alternatives[0]!.phases[0]!.id },
    ];
    expect((await load()).schedule).toMatchObject(expected);
    expect((await getPlan(team.dentist, plan.id, 1)).schedule).toMatchObject(expected);
  });

  it("refuses a per-phase schedule when no phase has an accepted amount", async () => {
    const d = await draft();
    await d.line("whitening", { discount: "100" });
    await presentPlan(team.coordinator, d.plan.id, {});
    const alternative = (await d.load()).version.alternatives[0]!;
    await acceptPlan(team.coordinator, d.plan.id, {
      alternativeId: alternative.id,
      lineIds: alternative.phases.flatMap((p) => p.lines.map((l) => l.id)),
      evidence: "signature_on_paper",
      channel: "in_person",
      signerName: "Plan Patient",
    });
    await refuses(schedulePerPhase(team.coordinator, d.plan.id), "schedule_mismatch");
    expect((await d.load()).schedule).toEqual([]);
  });

  it("refuses cash of 1,000 € or more for one plan, even in parts", async () => {
    const { plan, accept, load } = await presented();
    await accept();
    const cash = (amount: string) =>
      recordPayment(team.receptionist, plan.id, { method: "cash", amount, receivedOn: "2026-01-14" });
    await refuses(cash("1000"), "cash_limit");
    await cash("600");
    await refuses(cash("400"), "cash_limit");
    await recordPayment(team.receptionist, plan.id, {
      method: "card",
      amount: "400",
      receivedOn: "2026-01-14",
    });
    expect((await load()).paidCents).toBe(100_000);
    await refuses(
      recordPayment(team.hygienist, plan.id, { method: "card", amount: "1", receivedOn: "2026-01-14" }),
      "forbidden",
    );
  });

  it("moves with the financing request", async () => {
    const { plan, accept, load } = await presented();
    await accept();
    await addFinancing(team.coordinator, plan.id, {
      lender: "Banco Ejemplo",
      amount: "1280",
      termMonths: 12,
      clinicFee: "4,5",
    });
    const detail = await load();
    expect(detail.plan.stage).toBe("financing_pending");
    expect(detail.financing[0]).toMatchObject({ clinicFeeBps: 450, linkedCredit: true });
    await setFinancingStatus(team.coordinator, plan.id, detail.financing[0]!.id, "approved");
    expect((await load()).plan.stage).toBe("accepted");
  });

  it("does not send money to people who may not see it", async () => {
    const { plan, accept } = await presented();
    await accept();
    await recordPayment(team.receptionist, plan.id, {
      method: "card",
      amount: "100",
      receivedOn: "2026-01-14",
    });
    expect(await getPlan(team.hygienist, plan.id)).toMatchObject({ payments: [], paidCents: 0 });
    await refuses(planBoard(team.hygienist, {}), "forbidden");
  });
});

describe("cancelling a payment", () => {
  async function paid(method: "card" | "cash" = "card", amount = "480") {
    const d = await presented();
    await d.accept();
    await recordPayment(team.receptionist, d.plan.id, { method, amount, receivedOn: "2026-01-14" });
    const payment = (await d.load()).payments[0]!;
    return { ...d, payment };
  }

  it("keeps the payment on record, crossed out, and stops counting it as paid", async () => {
    const { plan, load, payment } = await paid("card", "4800");
    expect((await load()).paidCents).toBe(480_000);
    await cancelPayment(team.receptionist, payment.id, { reason: "  typed 4,800 instead of 480  " });
    const detail = await load();
    expect(detail.paidCents).toBe(0);
    expect(detail.payments).toMatchObject([
      {
        id: payment.id,
        amountCents: 480_000,
        cancelledBy: team.receptionist.actor.userId,
        cancelledByName: team.receptionist.actor.name,
        cancelReason: "typed 4,800 instead of 480",
      },
    ]);
    expect(detail.payments[0]!.cancelledAt).toEqual(team.receptionist.now());
    const [audit] = await db
      .select()
      .from(t.auditLog)
      .where(and(eq(t.auditLog.action, "payment.cancelled"), eq(t.auditLog.entityId, payment.id)));
    expect(audit).toMatchObject({
      entity: "payment",
      patientId: plan.patientId,
      changes: { amountCents: 480_000, method: "card", reason: "typed 4,800 instead of 480" },
    });
    const [activity] = await db
      .select()
      .from(t.activities)
      .where(and(eq(t.activities.type, "payment.cancelled"), eq(t.activities.planId, plan.id)));
    expect(activity).toMatchObject({
      patientId: plan.patientId,
      payload: {
        number: plan.number,
        method: "card",
        amountCents: 480_000,
        reason: "typed 4,800 instead of 480",
      },
    });
  });

  it("cancels a payment only once, even when two people press at the same moment", async () => {
    const { load, payment } = await paid();
    const results = await Promise.allSettled([
      cancelPayment(team.receptionist, payment.id, { reason: "first" }),
      cancelPayment(team.manager, payment.id, { reason: "second" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const before = (await load()).payments[0]!;
    await refuses(cancelPayment(team.coordinator, payment.id, { reason: "third" }), "payment_cancelled");
    const after = (await load()).payments[0]!;
    expect(after).toEqual(before);
    expect(["first", "second"]).toContain(after.cancelReason);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "payment_cancelled" });
  });

  it("needs a reason and the right to record payments", async () => {
    const { load, payment } = await paid();
    await expect(cancelPayment(team.receptionist, payment.id, { reason: "   " })).rejects.toThrow("required");
    await expect(cancelPayment(team.receptionist, payment.id, { reason: "x".repeat(501) })).rejects.toThrow(
      "too_long",
    );
    await refuses(cancelPayment(team.dentist, payment.id, { reason: "x" }), "forbidden");
    await refuses(cancelPayment(team.hygienist, payment.id, { reason: "x" }), "forbidden");
    const other = await makeTeam(db);
    await refuses(cancelPayment(other.receptionist, payment.id, { reason: "x" }), "not_found");
    await refuses(cancelPayment(team.receptionist, crypto.randomUUID(), { reason: "x" }), "not_found");
    expect((await load()).payments[0]!.cancelledAt).toBeNull();
  });

  it("lets a new cash payment through once the wrong one is cancelled", async () => {
    const { plan, load, payment } = await paid("cash", "900");
    const cash = () =>
      recordPayment(team.receptionist, plan.id, { method: "cash", amount: "900", receivedOn: "2026-01-14" });
    await refuses(cash(), "cash_limit");
    await cancelPayment(team.receptionist, payment.id, { reason: "wrong plan" });
    await cash();
    expect((await load()).paidCents).toBe(90_000);
  });

  it("goes into the patient's data copy with who cancelled it and why", async () => {
    const { patient, payment } = await paid();
    await cancelPayment(team.receptionist, payment.id, { reason: "wrong plan" });
    const copy = await exportPatient(team.manager, patient.id);
    expect(copy.payments).toMatchObject([
      {
        id: payment.id,
        cancelledAt: team.receptionist.now(),
        cancelledBy: team.receptionist.actor.userId,
        cancelReason: "wrong plan",
      },
    ]);
  });

  it("refuses a payment that is only half cancelled", async () => {
    const { payment } = await paid();
    const insert = db.insert(t.payments).values({
      clinicId: team.clinic.id,
      patientId: payment.patientId,
      planId: payment.planId,
      method: "card",
      amountCents: 100,
      receivedOn: "2026-01-14",
      recordedBy: team.receptionist.actor.userId!,
      cancelledAt: new Date(),
    });
    expect(
      pgError(
        await insert.then(
          () => null,
          (e: unknown) => e,
        ),
      )?.constraint,
    ).toBe("payments_cancel_ck");
  });

  it("refuses a payment cancelled by somebody but with no reason", async () => {
    const { payment } = await paid();
    const insert = db.insert(t.payments).values({
      clinicId: team.clinic.id,
      patientId: payment.patientId,
      planId: payment.planId,
      method: "card",
      amountCents: 100,
      receivedOn: "2026-01-14",
      recordedBy: team.receptionist.actor.userId!,
      cancelledAt: new Date(),
      cancelledBy: team.manager.actor.userId!,
    });
    expect(
      pgError(
        await insert.then(
          () => null,
          (e: unknown) => e,
        ),
      )?.constraint,
    ).toBe("payments_cancel_ck");
  });

  it("names who cancelled the payment, not who recorded it", async () => {
    const { load, payment } = await paid();
    expect(payment.recordedBy).toBe(team.receptionist.actor.userId);
    await cancelPayment(team.manager, payment.id, { reason: "wrong plan" });
    expect((await load()).payments[0]).toMatchObject({
      cancelledBy: team.manager.actor.userId,
      cancelledByName: team.manager.actor.name,
    });
  });

  it("does not find a payment by an id that is not one", async () => {
    await refuses(cancelPayment(team.receptionist, "not-a-uuid", { reason: "x" }), "not_found");
  });
});

describe("the plan board", () => {
  it("adds what the patient accepted, not what was quoted", async () => {
    const other = await makeTeam(db);
    const prices = await makeCatalogue(db, other.clinic);
    const patient = await createPatient(other.receptionist, { firstName: "Half", lastName: "Accepted" });
    const plan = await createPlan(other.dentist, {
      patientId: patient.id,
      title: "x",
      dentistId: other.dentist.actor.userId!,
    });
    const first = (await getPlan(other.dentist, plan.id)).version.alternatives[0]!;
    for (const procedure of [prices.implant, prices.whitening])
      await saveLine(other.dentist, plan.id, null, {
        phaseId: first.phases[0]!.id,
        procedureId: procedure.id,
        priceListId: prices.list.id,
        tooth: procedure.unit === "tooth" ? 11 : null,
      });
    await presentPlan(other.coordinator, plan.id, {});
    const { version } = await getPlan(other.coordinator, plan.id);
    const lines = version.alternatives[0]!.phases[0]!.lines;
    await acceptPlan(other.coordinator, plan.id, {
      alternativeId: version.alternatives[0]!.id,
      lineIds: [lines.find((line) => line.code === "IMP-01")!.id],
      evidence: "signature_on_paper",
      channel: "in_person",
      signerName: "Half Accepted",
    });
    const accepted = (await planBoard(other.coordinator, {})).find((c) => c.stage === "accepted");
    expect(accepted).toMatchObject({ count: 1, cents: 120_000 });
  });

  it("counts and adds every card of a stage and filters by value band", async () => {
    const other = await makeTeam(db);
    const prices = await makeCatalogue(db, other.clinic);
    for (const tooth of [11, 12]) {
      const patient = await createPatient(other.receptionist, {
        firstName: "Board",
        lastName: String(tooth),
        source: "referral",
      });
      const plan = await createPlan(other.dentist, {
        patientId: patient.id,
        title: "x",
        dentistId: other.dentist.actor.userId!,
      });
      const phaseId = (await getPlan(other.dentist, plan.id)).version.alternatives[0]!.phases[0]!.id;
      await savePhase(other.dentist, plan.id, {
        alternativeId: (await getPlan(other.dentist, plan.id)).version.alternatives[0]!.id,
        name: "Second",
      });
      await saveLine(other.dentist, plan.id, null, {
        phaseId,
        procedureId: tooth === 11 ? prices.implant.id : prices.whitening.id,
        priceListId: prices.list.id,
        tooth: tooth === 11 ? 11 : null,
      });
    }
    const drafts = async (filters: Parameters<typeof planBoard>[1]) =>
      (await planBoard(at(other.coordinator, "2026-01-20T10:00:00Z"), filters)).find(
        (c) => c.stage === "draft",
      )!;
    expect(await drafts({})).toMatchObject({ count: 2, cents: 150_000 });
    expect((await drafts({ band: "from_300" })).count).toBe(2);
    expect((await drafts({ band: "over_5000" })).count).toBe(0);
    expect((await drafts({ source: "walk_in" })).count).toBe(0);
  });

  describe("waiting for an answer for more than 7 days", () => {
    const now = "2026-03-20T10:00:00Z";
    async function quotes() {
      const other = await makeTeam(db);
      const prices = await makeCatalogue(db, other.clinic);
      const quote = async (name: string, presentedAt: string | null) => {
        const patient = await createPatient(other.receptionist, { firstName: "Waiting", lastName: name });
        const plan = await createPlan(other.dentist, {
          patientId: patient.id,
          title: name,
          dentistId: other.dentist.actor.userId!,
        });
        const { version } = await getPlan(other.dentist, plan.id);
        await saveLine(other.dentist, plan.id, null, {
          phaseId: version.alternatives[0]!.phases[0]!.id,
          procedureId: prices.implant.id,
          priceListId: prices.list.id,
          tooth: 11,
        });
        if (presentedAt) await presentPlan(at(other.coordinator, presentedAt), plan.id, {});
        return plan;
      };
      const eight = await quote("Eight days", "2026-03-12T09:00:00Z");
      const six = await quote("Six days", "2026-03-14T09:00:00Z");
      const negotiating = await quote("Negotiating", "2026-03-01T09:00:00Z");
      await movePlan(at(other.coordinator, "2026-03-10T09:00:00Z"), negotiating.id, { stage: "negotiation" });
      const accepted = await quote("Accepted", "2026-03-01T09:00:00Z");
      const { version } = await getPlan(other.coordinator, accepted.id);
      await acceptPlan(at(other.coordinator, "2026-03-05T09:00:00Z"), accepted.id, {
        alternativeId: version.alternatives[0]!.id,
        lineIds: version.alternatives[0]!.phases[0]!.lines.map((line) => line.id),
        evidence: "signature_on_paper",
        channel: "in_person",
        signerName: "Waiting Accepted",
      });
      await quote("Draft", null);
      return { other, eight, six, negotiating, accepted };
    }

    it("shows only presented and negotiation quotes presented more than 7 days ago", async () => {
      const { other, eight, six, negotiating } = await quotes();
      const columns = await planBoard(at(other.coordinator, now), { waiting: "1" });
      const ids = columns.flatMap((column) => column.cards.map((card) => card.plan.id));
      expect(ids.sort()).toEqual([eight.id, negotiating.id].sort());
      expect(ids).not.toContain(six.id);
      for (const column of columns)
        if (column.stage !== "presented" && column.stage !== "negotiation") expect(column.count).toBe(0);
      const all = await planBoard(at(other.coordinator, now), {});
      expect(all.find((column) => column.stage === "draft")!.count).toBe(1);
      expect(all.find((column) => column.stage === "accepted")!.count).toBe(1);
    });

    it("counts the same quotes the filtered board shows, for people who may see money", async () => {
      const { other } = await quotes();
      const ctx = at(other.manager, now);
      const columns = await planBoard(ctx, { waiting: "1" });
      const waiting = columns
        .filter((column) => column.stage === "presented" || column.stage === "negotiation")
        .reduce((sum, column) => sum + column.count, 0);
      expect(await quotesWaitingCount(ctx)).toBe(2);
      expect(await quotesWaitingCount(ctx)).toBe(waiting);
      await refuses(quotesWaitingCount(at(other.hygienist, now)), "forbidden");
    });
  });
});
