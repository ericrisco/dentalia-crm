import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { noRequest } from "@/server/context";
import { type Database, t } from "@/server/db";
import { bookAppointment, setAppointmentStatus } from "@/server/modules/agenda";
import {
  createIntakeSource,
  importLeads,
  receiveWebhook,
  setIntakeSourceActive,
  signWebhook,
} from "@/server/modules/intake";
import {
  convertLead,
  createLead,
  findLead,
  listLeads,
  logContact,
  moveLead,
  waitingLeads,
} from "@/server/modules/leads";
import { createPatient, findPatient } from "@/server/modules/patients";
import { timeline } from "@/server/modules/timeline";
import { at, makeCadence, makeTeam, NOW, testDatabase } from "../support/db";
import { refuses } from "../support/expect";

let db: Database;
let team: Awaited<ReturnType<typeof makeTeam>>;
let phone = 600_000_000;
const utf8 = (text: string) => new TextEncoder().encode(text);
const newLead = (over: Partial<Parameters<typeof createLead>[1]> = {}) =>
  createLead(team.receptionist, {
    name: "Marcos Vidal Roca",
    phone: String(++phone),
    source: "google_ads",
    campaign: "implants-winter",
    ...over,
  });
const book = (leadId: string, time: string) =>
  bookAppointment(team.receptionist, {
    leadId,
    chairId: team.chair.id,
    professionalId: team.dentist.actor.userId!,
    type: "first_visit_free",
    day: "2026-01-14",
    time,
    durationMinutes: 30,
  });

beforeAll(async () => {
  db = await testDatabase();
  team = await makeTeam(db);
  await makeCadence(db, team.clinic, "lead_created", [0, 1]);
});

describe("speed to lead", () => {
  it("counts a lead as late only after the clinic's limit, until someone answers", async () => {
    const lead = await newLead();
    const after = (minutes: number) =>
      at(team.receptionist, new Date(NOW.getTime() + minutes * 60_000).toISOString());
    expect((await waitingLeads(after(14))).late).toBe(0);
    expect((await waitingLeads(after(16))).late).toBe(1);
    expect(
      (await listLeads(after(16), { q: "", late: "1", page: 1 })).rows.map((row) => row.lead.id),
    ).toEqual([lead.id]);
    await logContact(after(20), lead.id, { channel: "phone", outcome: "no_answer" });
    expect((await waitingLeads(after(30))).total).toBe(0);
    const answered = await findLead(team.receptionist, lead.id);
    expect(answered.stage).toBe("contacted");
    expect(answered.firstResponseAt).toEqual(after(20).now());
  });

  it("does not stop the clock for an inbound call", async () => {
    const lead = await newLead();
    await logContact(team.receptionist, lead.id, {
      channel: "phone",
      direction: "inbound",
      outcome: "reached",
    });
    expect((await findLead(team.receptionist, lead.id)).firstResponseAt).toBeNull();
    await moveLead(team.receptionist, lead.id, { stage: "lost", lostReason: "spam" });
  });

  it("creates call-back tasks and stops them at the first answer", async () => {
    const lead = await newLead();
    const open = () => db.$count(t.tasks, eq(t.tasks.leadId, lead.id));
    expect(await open()).toBe(2);
    await logContact(team.receptionist, lead.id, { channel: "whatsapp", outcome: "message_sent" });
    const tasks = await db.select().from(t.tasks).where(eq(t.tasks.leadId, lead.id));
    expect(tasks.every((task) => task.status === "cancelled")).toBe(true);
  });

  it("stops the call-back tasks when the first visit is booked without logging a contact", async () => {
    const lead = await newLead();
    const other = await newLead();
    await book(lead.id, "17:00");
    const statuses = async (leadId: string) =>
      (await db.select().from(t.tasks).where(eq(t.tasks.leadId, leadId))).map((task) => task.status);
    expect(await statuses(lead.id)).toEqual(["cancelled", "cancelled"]);
    expect(await statuses(other.id)).toEqual(["open", "open"]);
  });
});

describe("the acquisition board", () => {
  it("only lets a card enter a stage it has earned", async () => {
    const lead = await newLead();
    const move = (input: Parameters<typeof moveLead>[2]) => moveLead(team.receptionist, lead.id, input);
    await refuses(move({ stage: "contacted" }), "reason_required");
    await refuses(move({ stage: "visit_booked" }), "visit_required");
    await refuses(move({ stage: "attended" }), "visit_required");
    await expect(move({ stage: "lost" } as never)).rejects.toThrow("reason_required");
    await move({ stage: "contacted", channel: "phone", outcome: "reached" });
    const { appointment } = await book(lead.id, "11:00");
    expect((await findLead(team.receptionist, lead.id)).stage).toBe("visit_booked");
    await setAppointmentStatus(team.receptionist, appointment.id, "attended");
    expect((await findLead(team.receptionist, lead.id)).stage).toBe("attended");
  });

  it("keeps the reason of a lost lead and clears it on reopening", async () => {
    const lead = await newLead();
    await moveLead(team.receptionist, lead.id, { stage: "lost", lostReason: "price", lostNote: "Comparing" });
    expect(await findLead(team.receptionist, lead.id)).toMatchObject({
      stage: "lost",
      lostReason: "price",
      lostNote: "Comparing",
    });
    await moveLead(team.receptionist, lead.id, { stage: "new" });
    expect(await findLead(team.receptionist, lead.id)).toMatchObject({ stage: "new", lostReason: null });
  });
});

describe("conversion", () => {
  it("carries source, campaign and history to the patient", async () => {
    const lead = await newLead({ message: "Quiero información" });
    await logContact(team.receptionist, lead.id, { channel: "phone", outcome: "reached" });
    const { appointment } = await book(lead.id, "12:00");
    const patient = await convertLead(team.receptionist, lead.id, {});
    expect(patient).toMatchObject({
      firstName: "Marcos",
      lastName: "Vidal Roca",
      source: "google_ads",
      campaign: "implants-winter",
    });
    const [moved] = await db.select().from(t.appointments).where(eq(t.appointments.id, appointment.id));
    expect(moved).toMatchObject({ patientId: patient.id, leadId: lead.id });
    const { items } = await timeline(team.receptionist, { patientId: patient.id });
    expect(items.map((item) => item.type)).toEqual(
      expect.arrayContaining([
        "lead.created",
        "contact.logged",
        "appointment.booked",
        "patient.created",
        "lead.stage_changed",
      ]),
    );
    await refuses(convertLead(team.receptionist, lead.id, {}), "lead_closed");
    await refuses(
      moveLead(team.receptionist, lead.id, { stage: "lost", lostReason: "other" }),
      "lead_closed",
    );
  });

  it("warns about a duplicate and can link to the existing patient instead", async () => {
    const existing = await createPatient(team.receptionist, {
      firstName: "Nora",
      lastName: "Ibáñez",
      phone: "+34 655 10 20 30",
      source: "referral",
    });
    const lead = await newLead({ name: "Nora Ibáñez", phone: "655102030" });
    await refuses(convertLead(team.receptionist, lead.id, {}), "duplicate_patient");
    const patient = await convertLead(team.receptionist, lead.id, { patientId: existing.id });
    expect(patient.id).toBe(existing.id);
    expect((await findPatient(team.receptionist, existing.id)).source).toBe("referral");
  });
});

describe("webhook intake", () => {
  const body = JSON.stringify({
    name: "Web Person",
    email: "web@example.com",
    message: "<script>alert(1)</script>",
    external_id: "form-1",
  });
  const stamp = String(NOW.getTime() / 1000);
  const send = (
    sourceId: string,
    over: Partial<{ signature: string; timestamp: string; body: string }> = {},
  ) => receiveWebhook(db, { sourceId, signature: "", timestamp: stamp, body, ...over }, noRequest(), NOW);

  it("accepts a signed call once and refuses everything else", async () => {
    const { id, secret } = await createIntakeSource(team.manager, { name: "Website", source: "web_form" });
    const signature = signWebhook(secret, stamp, body);
    expect((await send(id, { signature: signWebhook("other", stamp, body) })).status).toBe(401);
    expect((await send(id, { signature, body: body.replace("Web", "Evil") })).status).toBe(401);
    const old = String(NOW.getTime() / 1000 - 301);
    expect((await send(id, { signature: signWebhook(secret, old, body), timestamp: old })).status).toBe(401);
    expect((await send(id, { signature: signWebhook(secret, "NaN", body), timestamp: "NaN" })).status).toBe(
      401,
    );
    const first = await send(id, { signature });
    expect(first.status).toBe(201);
    expect((await send(id, { signature })).status).toBe(409);
    const again = `${body} `;
    expect((await send(id, { body: again, signature: signWebhook(secret, stamp, again) })).status).toBe(200);
    const [lead] = await db.select().from(t.leads).where(eq(t.leads.externalId, "form-1"));
    expect(lead).toMatchObject({
      source: "web_form",
      clinicId: team.clinic.id,
      message: "<script>alert(1)</script>",
      ownerId: null,
    });
    await setIntakeSourceActive(team.manager, id, false);
    const next = `${body}  `;
    expect((await send(id, { body: next, signature: signWebhook(secret, stamp, next) })).status).toBe(401);
  });

  it("stores the secret encrypted and lets only management create one", async () => {
    const { id, secret } = await createIntakeSource(team.manager, { name: "Landing", source: "google_ads" });
    const [row] = await db.select().from(t.intakeSources).where(eq(t.intakeSources.id, id));
    expect(row!.secretEncrypted).not.toContain(secret);
    await refuses(createIntakeSource(team.receptionist, { name: "x", source: "web_form" }), "forbidden");
  });
});

describe("CSV import", () => {
  it("imports good rows and explains the bad ones by line", async () => {
    const csv =
      "Name;Phone;Email;Source\nAna Ruiz;611222333;;referral\nNo Contact;;;phone\nBad Source;611222334;;carrier_pigeon\n";
    expect(await importLeads(team.receptionist, utf8(csv))).toEqual({
      imported: 1,
      errors: [
        { line: 3, field: "phone", code: "phone_or_email" },
        { line: 4, field: "source", code: "required" },
      ],
    });
    await refuses(importLeads(team.receptionist, utf8("foo,bar\n1,2\n")), "csv_invalid");
    await refuses(importLeads(team.hygienist, utf8(csv)), "forbidden");
  });

  const names = async (q: string) =>
    (await listLeads(team.receptionist, { q, page: 1 })).rows.map((row) => row.lead.name);

  it("reads a file Excel saved as Windows-1252 without breaking the accents", async () => {
    // Í, ñ and ú have the same code points in Windows-1252 and Latin-1.
    const bytes = new Uint8Array(Buffer.from("name;phone\r\nÍñigo Muñoz;611222999\r\n", "latin1"));
    expect(await importLeads(team.receptionist, bytes)).toEqual({ imported: 1, errors: [] });
    expect(await names("Muñoz")).toEqual(["Íñigo Muñoz"]);
    expect(await names("munoz")).toEqual(["Íñigo Muñoz"]);
  });

  it("reads UTF-8 files with and without a BOM", async () => {
    await importLeads(team.receptionist, utf8("name;phone\nÍñiga Muñiz;611222998\n"));
    await importLeads(team.receptionist, utf8("﻿name;phone\nÍñigu Muñuz;611222997\n"));
    expect(await names("Íñiga Muñiz")).toEqual(["Íñiga Muñiz"]);
    expect(await names("Íñigu Muñuz")).toEqual(["Íñigu Muñuz"]);
  });

  it("refuses a file whose characters cannot be read, and creates nothing", async () => {
    await refuses(
      importLeads(team.receptionist, utf8("name;phone\nRo�a Broken;611222996\n")),
      "csv_encoding",
    );
    expect(await names("Broken")).toEqual([]);
  });
});
