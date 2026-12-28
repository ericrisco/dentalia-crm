import { beforeAll, describe, expect, it } from "vitest";
import { type Ctx } from "@/server/context";
import { type Database, t } from "@/server/db";
import { bookAppointment, setAppointmentStatus } from "@/server/modules/agenda";
import {
  acceptanceByBand,
  bySource,
  headline,
  lostReasons,
  parsePeriod,
  pipelineValue,
  presetPeriod,
  previousPeriod,
  recallCompliance,
  saveSpend,
} from "@/server/modules/kpis";
import { convertLead, createLead, logContact } from "@/server/modules/leads";
import { createPatient } from "@/server/modules/patients";
import { at, makeTeam, testDatabase } from "../support/db";
import { refuses } from "../support/expect";

/* A small fixture whose answers can be worked out by hand from docs/kpis.md. */
let db: Database;
let ctx: Ctx;
const january = { from: "2026-01-01", to: "2026-01-31" };

beforeAll(async () => {
  db = await testDatabase();
  const team = await makeTeam(db);
  ctx = team.manager;
  const clinicId = team.clinic.id;
  const dentistId = team.dentist.actor.userId!;
  const patientId = (await createPatient(team.receptionist, { firstName: "Kpi", lastName: "Fixture" })).id;
  const lead = (
    name: string,
    source: "referral" | "google_ads",
    createdAt: string,
    minutes: number | null,
  ) => ({
    clinicId,
    name,
    source,
    phone: "600000000",
    createdAt: new Date(createdAt),
    firstResponseAt: minutes === null ? null : new Date(Date.parse(createdAt) + minutes * 60_000),
  });
  const leads = await db
    .insert(t.leads)
    .values([
      lead("a", "google_ads", "2026-01-10T10:00:00Z", 5),
      lead("b", "google_ads", "2026-01-11T10:00:00Z", 15),
      lead("c", "referral", "2026-01-12T10:00:00Z", 100),
      lead("d", "referral", "2026-01-13T10:00:00Z", null),
      // 23:30 UTC on 31 December is already 1 January in Madrid.
      lead("new year", "referral", "2025-12-31T23:30:00Z", 10),
      lead("december", "referral", "2025-12-31T22:30:00Z", 10),
    ])
    .returning();
  const visit = (
    hour: number,
    status: "attended" | "no_show" | "late_cancelled" | "cancelled",
    type: "first_visit_free" | "treatment",
    leadId: string | null,
  ) => ({
    clinicId,
    patientId: leadId ? null : patientId,
    leadId,
    chairId: team.chair.id,
    professionalId: dentistId,
    type,
    status,
    startsAt: new Date(Date.UTC(2026, 0, 14, hour)),
    endsAt: new Date(Date.UTC(2026, 0, 14, hour, 30)),
  });
  await db
    .insert(t.appointments)
    .values([
      visit(8, "attended", "first_visit_free", leads[0]!.id),
      visit(9, "attended", "first_visit_free", leads[2]!.id),
      visit(10, "no_show", "first_visit_free", leads[1]!.id),
      visit(11, "late_cancelled", "first_visit_free", leads[3]!.id),
      visit(12, "cancelled", "first_visit_free", leads[3]!.id),
      visit(13, "attended", "treatment", null),
    ]);
  const plan = (number: number, totalCents: number, over: Partial<typeof t.treatmentPlans.$inferInsert>) => ({
    clinicId,
    patientId,
    dentistId,
    number,
    title: "x",
    totalCents,
    stage: "presented" as const,
    presentedAt: new Date("2026-01-15T10:00:00Z"),
    ...over,
  });
  await db.insert(t.treatmentPlans).values([
    plan(1, 20_000, {
      stage: "accepted",
      acceptedAt: new Date("2026-01-16T10:00:00Z"),
      acceptedCents: 20_000,
    }),
    plan(2, 200_000, {
      stage: "in_treatment",
      acceptedAt: new Date("2026-01-20T10:00:00Z"),
      acceptedCents: 150_000,
      startedAt: new Date("2026-02-02T10:00:00Z"),
      leadId: leads[2]!.id,
    }),
    plan(3, 80_000, { stage: "rejected", lostReason: "price", closedAt: new Date("2026-01-25T10:00:00Z") }),
    plan(4, 700_000, {}),
    plan(5, 50_000, { stage: "draft", presentedAt: null }),
  ]);
  await db.insert(t.payments).values([
    {
      clinicId,
      patientId,
      method: "card",
      amountCents: 10_000,
      receivedOn: "2026-01-31",
      recordedBy: dentistId,
    },
    {
      clinicId,
      patientId,
      method: "card",
      amountCents: 480_000,
      receivedOn: "2026-01-20",
      recordedBy: dentistId,
      cancelledAt: new Date("2026-01-20T10:05:00Z"),
      cancelledBy: dentistId,
      cancelReason: "typed 4,800 instead of 480",
    },
    {
      clinicId,
      patientId,
      method: "card",
      amountCents: 99_999,
      receivedOn: "2026-02-01",
      recordedBy: dentistId,
    },
  ]);
  await db.insert(t.recallSchedules).values([
    { clinicId, patientId, type: "hygiene", intervalMonths: 6, dueOn: "2026-01-13" },
    { clinicId, patientId, type: "implant_review", intervalMonths: 12, dueOn: "2026-01-14" },
    {
      clinicId,
      patientId,
      type: "ortho_retention",
      intervalMonths: 12,
      dueOn: "2025-01-01",
      isActive: false,
    },
  ]);
});

describe("headline figures", () => {
  it("match the hand-worked fixture", async () => {
    expect(await headline(ctx, january)).toEqual({
      newLeads: 5,
      answeredLeads: 4,
      medianResponseMinutes: 12.5,
      newPatients: 2,
      firstVisits: { attended: 2, missed: 2 },
      showRate: 0.5,
      presented: 4,
      presentedCents: 1_000_000,
      acceptedOfPresented: 2,
      acceptedOfPresentedCents: 170_000,
      acceptanceRate: 0.5,
      acceptanceValueRate: 0.17,
      accepted: 2,
      started: 1,
      startedRate: 0.5,
      producedCents: 0,
      collectedCents: 10_000,
      noShows: 1,
      noShowRate: 0.25,
    });
  });
  it("say nothing instead of zero when there is nothing to divide", async () => {
    const empty = await headline(ctx, { from: "2024-01-01", to: "2024-01-31" });
    expect([empty.showRate, empty.acceptanceRate, empty.medianResponseMinutes]).toEqual([null, null, null]);
    expect(empty.newLeads).toBe(0);
  });
  it("need the permission", async () => {
    const team = await makeTeam(db);
    await refuses(headline(team.receptionist, january), "forbidden");
  });
});

describe("breakdowns", () => {
  it("split acceptance by the size of the quote", async () => {
    expect(
      (await acceptanceByBand(ctx, january)).map(({ band, presented, accepted }) => [
        band,
        presented,
        accepted,
      ]),
    ).toEqual([
      ["under_300", 1, 1],
      ["from_300", 1, 0],
      ["from_1500", 1, 1],
      ["over_5000", 1, 0],
    ]);
  });
  it("put a quote on a band limit in the band that starts there, so the bands add up to the total", async () => {
    const team = await makeTeam(db);
    const patientId = (await createPatient(team.receptionist, { firstName: "Band", lastName: "Limits" })).id;
    const totals = [0, 29_999, 30_000, 149_999, 150_000, 499_999, 500_000];
    await db.insert(t.treatmentPlans).values(
      totals.map((totalCents, index) => ({
        clinicId: team.clinic.id,
        patientId,
        dentistId: team.dentist.actor.userId!,
        number: index + 1,
        title: "x",
        totalCents,
        stage: totalCents === 150_000 ? ("accepted" as const) : ("presented" as const),
        presentedAt: new Date("2026-01-15T10:00:00Z"),
        ...(totalCents === 150_000
          ? { acceptedAt: new Date("2026-01-16T10:00:00Z"), acceptedCents: 140_000 }
          : {}),
      })),
    );
    const bands = await acceptanceByBand(team.manager, january);
    expect(bands.map(({ band, presented }) => [band, presented])).toEqual([
      ["under_300", 2],
      ["from_300", 2],
      ["from_1500", 2],
      ["over_5000", 1],
    ]);
    const total = await headline(team.manager, january);
    const sum = (key: "presented" | "cents" | "acceptedCents") =>
      bands.reduce((acc, row) => acc + row[key], 0);
    expect([sum("presented"), sum("cents"), sum("acceptedCents")]).toEqual([
      total.presented,
      total.presentedCents,
      total.acceptedOfPresentedCents,
    ]);
  });
  it("follow each source from lead to euros and cost", async () => {
    await saveSpend(ctx, { source: "google_ads", month: "2026-01", amount: "300" });
    const rows = await bySource(ctx, january);
    expect(rows.find((r) => r.source === "google_ads")).toMatchObject({
      leads: 2,
      visits: 2,
      patients: 1,
      spendCents: 30_000,
      cacCents: 30_000,
    });
    expect(rows.find((r) => r.source === "referral")).toMatchObject({
      leads: 3,
      patients: 1,
      acceptedCents: 150_000,
      spendCents: null,
      cacCents: null,
    });
  });
  it("follow a lead converted before its first visit was booked from the patient's record", async () => {
    const team = await makeTeam(db);
    await saveSpend(team.manager, { source: "google_ads", month: "2026-01", amount: "300" });
    const lead = await createLead(team.receptionist, {
      name: "Iker Sanz",
      phone: "611000001",
      source: "google_ads",
    });
    await logContact(team.receptionist, lead.id, { channel: "phone", outcome: "reached" });
    const patient = await convertLead(team.receptionist, lead.id, {});
    const ads = async () => (await bySource(team.manager, january)).find((r) => r.source === "google_ads");
    expect(await ads()).toMatchObject({ leads: 1, visits: 0, patients: 0, cacCents: null });
    const { appointment } = await bookAppointment(team.receptionist, {
      patientId: patient.id,
      chairId: team.chair.id,
      professionalId: team.dentist.actor.userId!,
      type: "first_visit_free",
      day: "2026-01-14",
      time: "09:00",
      durationMinutes: 30,
    });
    expect(await ads()).toMatchObject({ leads: 1, visits: 1, patients: 0, cacCents: null });
    await setAppointmentStatus(team.receptionist, appointment.id, "attended");
    expect(await ads()).toMatchObject({
      leads: 1,
      visits: 1,
      patients: 1,
      spendCents: 30_000,
      cacCents: 30_000,
    });
  });
  it("leave out the first visit an existing patient had before the lead arrived", async () => {
    const team = await makeTeam(db);
    const existing = await createPatient(team.receptionist, { firstName: "Olga", lastName: "Prieto" });
    const before = at(team.receptionist, "2026-01-12T08:00:00Z");
    const { appointment } = await bookAppointment(before, {
      patientId: existing.id,
      chairId: team.chair.id,
      professionalId: team.dentist.actor.userId!,
      type: "first_visit_free",
      day: "2026-01-12",
      time: "10:00",
      durationMinutes: 30,
    });
    await setAppointmentStatus(at(team.receptionist, "2026-01-12T12:00:00Z"), appointment.id, "attended");
    const lead = await createLead(team.receptionist, {
      name: "Olga Prieto",
      phone: "611000002",
      source: "referral",
    });
    await convertLead(team.receptionist, lead.id, { patientId: existing.id });
    expect((await bySource(team.manager, january)).find((r) => r.source === "referral")).toMatchObject({
      leads: 1,
      visits: 0,
      patients: 0,
    });
  });
  it("explain what was lost and what is open", async () => {
    expect(await lostReasons(ctx, january)).toEqual([{ reason: "price", plans: 1, cents: 80_000 }]);
    expect((await pipelineValue(ctx)).filter((row) => row.plans > 0)).toEqual([
      { stage: "draft", plans: 1, cents: 50_000 },
      { stage: "presented", plans: 1, cents: 700_000 },
      { stage: "accepted", plans: 1, cents: 20_000 },
      { stage: "in_treatment", plans: 1, cents: 150_000 },
    ]);
  });
  it("count only active schedules in recall compliance", async () =>
    expect(await recallCompliance(ctx)).toEqual({ total: 2, current: 1, rate: 0.5 }));
});

describe("periods", () => {
  it("compare with the same number of days before", () =>
    expect(previousPeriod({ from: "2026-03-01", to: "2026-03-31" })).toEqual({
      from: "2026-01-29",
      to: "2026-02-28",
    }));
  it("understand presets and refuse nonsense", () => {
    expect(presetPeriod("last_month", "2026-01-14")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(parsePeriod({ from: "2026-02-01", to: "2026-01-01" }, "2026-01-14").preset).toBe("quarter");
  });
});
