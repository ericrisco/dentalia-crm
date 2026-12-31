import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { type Database, t } from "@/server/db";
import { pgError } from "@/server/errors";
import {
  type AppointmentInput,
  bookAppointment,
  findSlots,
  leaveRebookCall,
  listAppointments,
  listChairs,
  listProfessionals,
  rebookCallOffer,
  rescheduleAppointment,
  setAppointmentStatus,
  visitsToConfirm,
  withVisitHolders,
} from "@/server/modules/agenda";
import { saveChair } from "@/server/modules/clinic";
import { createLead, findLead } from "@/server/modules/leads";
import { createPatient, findPatient } from "@/server/modules/patients";
import { listLapsed, listRecall, saveRecall } from "@/server/modules/recall";
import { exportPatient } from "@/server/modules/records";
import {
  completeTask,
  createTask,
  listTasks,
  postponeTask,
  type TaskFilters,
  teamOnlyCount,
} from "@/server/modules/tasks";
import { addNote, patientNotes, timeline } from "@/server/modules/timeline";
import { setUserActive } from "@/server/modules/users";
import { at, ctxFor, makeCadence, makeCatalogue, makeTeam, makeUser, testDatabase } from "../support/db";
import { refuses } from "../support/expect";

let db: Database;
let team: Awaited<ReturnType<typeof makeTeam>>;
let catalogue: Awaited<ReturnType<typeof makeCatalogue>>;
let patientId: string;

beforeAll(async () => {
  db = await testDatabase();
  team = await makeTeam(db);
  catalogue = await makeCatalogue(db, team.clinic);
  await makeCadence(db, team.clinic, "no_show", [0]);
  patientId = (await createPatient(team.receptionist, { firstName: "Agenda", lastName: "Patient" })).id;
});

const book = (over: Partial<AppointmentInput> = {}, ctx = team.receptionist) =>
  bookAppointment(ctx, {
    patientId,
    chairId: team.chair.id,
    professionalId: team.dentist.actor.userId!,
    type: "treatment",
    day: "2026-01-20",
    time: "10:00",
    durationMinutes: 60,
    ...over,
  });

describe("booking", () => {
  it("stores the clinic's wall-clock time as the right instant", async () => {
    const { appointment } = await book({ day: "2026-07-20" });
    expect(appointment.startsAt.toISOString()).toBe("2026-07-20T08:00:00.000Z");
    const [row] = await listAppointments(team.receptionist, { from: "2026-07-20", to: "2026-07-20" });
    expect(row!.appointment.id).toBe(appointment.id);
  });

  it("refuses to double-book a chair or a professional", async () => {
    await book({ day: "2026-01-21" });
    await refuses(
      book({ day: "2026-01-21", time: "10:30", professionalId: team.external.actor.userId! }),
      "chair_taken",
    );
    await refuses(book({ day: "2026-01-21", time: "10:30", chairId: team.chair2.id }), "professional_taken");
    await expect(book({ day: "2026-01-21", time: "11:00" })).resolves.toBeTruthy();
  });

  it("lets only one of two simultaneous bookings win", async () => {
    const results = await Promise.allSettled([book({ day: "2026-01-22" }), book({ day: "2026-01-22" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("frees the slot when a visit is cancelled", async () => {
    const { appointment } = await book({ day: "2026-01-23" });
    await setAppointmentStatus(team.receptionist, appointment.id, "cancelled");
    await expect(book({ day: "2026-01-23" })).resolves.toBeTruthy();
    await refuses(setAppointmentStatus(team.receptionist, appointment.id, "confirmed"), "status_not_allowed");
  });

  it("checks hours, dates and who may treat", async () => {
    await refuses(book({ time: "08:30" }), "outside_hours");
    await refuses(book({ time: "19:30" }), "outside_hours");
    await refuses(book({ day: "2026-01-13" }), "in_the_past");
    await refuses(book({ professionalId: team.receptionist.actor.userId! }), "professional_cannot_treat");
    const hygienist = team.hygienist.actor.userId!;
    await refuses(
      book({ professionalId: hygienist, procedureId: catalogue.implant.id }),
      "hygienist_not_allowed",
    );
    await refuses(book({ professionalId: hygienist, type: "first_visit_free" }), "hygienist_not_allowed");
    await expect(
      book({ professionalId: hygienist, procedureId: catalogue.cleaning.id, day: "2026-01-26" }),
    ).resolves.toBeTruthy();
    await refuses(book({}, team.external), "forbidden");
  });

  it("warns when a first visit is more than four days away", async () => {
    expect((await book({ type: "first_visit_free", day: "2026-01-18", time: "12:00" })).lateFirstVisit).toBe(
      false,
    );
    expect((await book({ type: "first_visit_free", day: "2026-01-19", time: "12:00" })).lateFirstVisit).toBe(
      true,
    );
  });

  it("moves a visit and offers only free slots", async () => {
    const { appointment } = await book({ day: "2026-01-27", time: "09:00" });
    const slots = await findSlots(team.receptionist, {
      chairId: team.chair.id,
      professionalId: team.dentist.actor.userId!,
      from: "2026-01-27",
      minutes: 60,
    });
    expect(slots[0]).toEqual({ day: "2026-01-27", time: "10:00" });
    await rescheduleAppointment(team.receptionist, appointment.id, {
      chairId: team.chair2.id,
      professionalId: team.dentist.actor.userId!,
      day: "2026-01-28",
      time: "16:00",
      durationMinutes: 45,
    });
    const [row] = await listAppointments(team.receptionist, { from: "2026-01-28", to: "2026-01-28" });
    expect(row).toMatchObject({ chair: { id: team.chair2.id }, appointment: { status: "booked" } });
  });
});

describe("visits to confirm", () => {
  it("lists booked patient and lead visits of one day and drops a visit once confirmed", async () => {
    const day = "2026-02-10";
    const own = (
      await createPatient(team.receptionist, {
        firstName: "Confirm",
        lastName: "Me",
        phone: "+34 600 111 222",
        preferredChannel: "whatsapp",
      })
    ).id;
    const lead = await createLead(team.receptionist, {
      name: "First Visit Lead",
      phone: "+34 600 333 444",
      source: "web_form",
    });
    const patientVisit = (await book({ patientId: own, day, time: "11:00" })).appointment;
    const leadVisit = (
      await book({ patientId: null, leadId: lead.id, type: "first_visit_free", day, time: "09:30" })
    ).appointment;
    const confirmed = (await book({ patientId: own, day, time: "12:00" })).appointment;
    await setAppointmentStatus(team.receptionist, confirmed.id, "confirmed");
    const cancelled = (await book({ patientId: own, day, time: "13:00" })).appointment;
    await setAppointmentStatus(team.receptionist, cancelled.id, "cancelled");
    await book({ patientId: own, day: "2026-02-11", time: "11:00" });

    const rows = await visitsToConfirm(team.receptionist, day);
    expect(rows.map((row) => row.appointment.id)).toEqual([leadVisit.id, patientVisit.id]);
    expect(rows[0]).toMatchObject({
      patient: null,
      lead: { name: "First Visit Lead", phone: "+34 600 333 444" },
    });
    expect(rows[1]).toMatchObject({ patient: { preferredChannel: "whatsapp", phone: "+34 600 111 222" } });

    await setAppointmentStatus(team.receptionist, patientVisit.id, "confirmed");
    expect((await visitsToConfirm(team.receptionist, day)).map((row) => row.appointment.id)).toEqual([
      leadVisit.id,
    ]);
  });

  it("shows a visiting dentist only their own visits and lets only agenda writers change them", async () => {
    const day = "2026-02-12";
    const external = team.external.actor.userId!;
    const mine = (await book({ day, time: "10:00", chairId: team.chair2.id, professionalId: external }))
      .appointment;
    const other = (await book({ day, time: "11:00" })).appointment;
    const ids = async (ctx: typeof team.receptionist) =>
      (await visitsToConfirm(ctx, day)).map((row) => row.appointment.id);
    expect(await ids(team.receptionist)).toEqual([mine.id, other.id]);
    expect(await ids(team.external)).toEqual([mine.id]);
    await refuses(visitsToConfirm(team.dpo, day), "forbidden");

    const assistant = ctxFor(db, team.clinic, await makeUser(db, team.clinic, ["assistant"]));
    expect(await ids(assistant)).toEqual([mine.id, other.id]);
    await refuses(setAppointmentStatus(assistant, other.id, "confirmed"), "forbidden");
    await refuses(setAppointmentStatus(team.external, mine.id, "confirmed"), "forbidden");
    // Even allowed to write the agenda, a visiting dentist cannot reach another dentist's visit.
    const writer = {
      ...team.external,
      actor: {
        ...team.external.actor,
        permissions: new Set([...team.external.actor.permissions, "agenda:write" as const]),
      },
    };
    await refuses(setAppointmentStatus(writer, other.id, "confirmed"), "not_found");
    expect(await ids(team.receptionist)).toEqual([mine.id, other.id]);
  });
});

describe("a no-show", () => {
  it("counts on the patient, creates a task, and can be corrected", async () => {
    const own = (await createPatient(team.receptionist, { firstName: "No", lastName: "Show" })).id;
    const { appointment } = await book({ patientId: own, day: "2026-01-14", time: "13:00" });
    await setAppointmentStatus(team.receptionist, appointment.id, "no_show");
    expect((await findPatient(team.receptionist, own)).noShowCount).toBe(1);
    const tasks = () => db.select().from(t.tasks).where(eq(t.tasks.appointmentId, appointment.id));
    expect(await tasks()).toMatchObject([{ status: "open", dueOn: "2026-01-14" }]);
    await setAppointmentStatus(team.receptionist, appointment.id, "attended");
    expect((await findPatient(team.receptionist, own)).noShowCount).toBe(0);
    expect(await tasks()).toMatchObject([{ status: "cancelled" }]);
  });

  it("stops the call to give another appointment once a new visit is booked", async () => {
    const own = (await createPatient(team.receptionist, { firstName: "Re", lastName: "Booked" })).id;
    const other = (await createPatient(team.receptionist, { firstName: "Still", lastName: "Missing" })).id;
    const missed = (await book({ patientId: own, day: "2026-01-14", time: "14:00" })).appointment;
    const otherMissed = (await book({ patientId: other, day: "2026-01-14", time: "15:00" })).appointment;
    await setAppointmentStatus(team.receptionist, missed.id, "no_show");
    await setAppointmentStatus(team.receptionist, otherMissed.id, "no_show");
    const manual = await createTask(team.receptionist, {
      title: "Ask about the X-ray",
      dueOn: "2026-01-16",
      patientId: own,
    });
    await book({ patientId: own, day: "2026-01-22", time: "17:00" });
    const status = async (column: typeof t.tasks.appointmentId | typeof t.tasks.id, id: string) =>
      (await db.select().from(t.tasks).where(eq(column, id))).map((task) => task.status);
    expect(await status(t.tasks.appointmentId, missed.id)).toEqual(["cancelled"]);
    expect(await status(t.tasks.appointmentId, otherMissed.id)).toEqual(["open"]);
    expect(await status(t.tasks.id, manual.id)).toEqual(["open"]);
  });

  it("stops the call for a lead with no patient once a new visit is booked", async () => {
    const lead = await createLead(team.receptionist, {
      name: "Lía Soto",
      phone: "611223344",
      source: "referral",
    });
    const visit = {
      patientId: null,
      leadId: lead.id,
      type: "first_visit_free" as const,
      durationMinutes: 30,
    };
    const missed = (await book({ ...visit, day: "2026-01-14", time: "16:30" })).appointment;
    await setAppointmentStatus(team.receptionist, missed.id, "no_show");
    const tasks = () => db.select().from(t.tasks).where(eq(t.tasks.appointmentId, missed.id));
    expect(await tasks()).toMatchObject([{ status: "open" }]);
    await book({ ...visit, day: "2026-01-23", time: "17:00" });
    expect(await tasks()).toMatchObject([{ status: "cancelled" }]);
  });

  it("cannot be recorded for a day that has not come", async () => {
    const { appointment } = await book({ day: "2026-01-29" });
    await refuses(setAppointmentStatus(team.receptionist, appointment.id, "no_show"), "not_started_yet");
  });
});

describe("a lead's first visit", () => {
  const leadVisit = async (name: string) => {
    const lead = await createLead(team.receptionist, { name, phone: "622334455", source: "referral" });
    const visit = (day: string, time: string) =>
      book({
        patientId: null,
        leadId: lead.id,
        type: "first_visit_free",
        chairId: team.chair2.id,
        day,
        time,
        durationMinutes: 30,
      }).then((r) => r.appointment);
    const stage = async () => (await findLead(team.receptionist, lead.id)).stage;
    return { lead, visit, stage };
  };

  it.each([
    ["cancelled", "2026-03-02"],
    ["late_cancelled", "2026-03-03"],
    ["no_show", "2026-01-14"],
  ] as const)("sends the lead back to contacted when its only visit is %s", async (status, day) => {
    const { lead, visit, stage } = await leadVisit(`Lead ${status}`);
    const appointment = await visit(day, "09:00");
    expect(await stage()).toBe("visit_booked");
    await setAppointmentStatus(team.receptionist, appointment.id, status);
    expect(await stage()).toBe("contacted");
    const activities = await db.select().from(t.activities).where(eq(t.activities.leadId, lead.id));
    expect(activities.filter((a) => a.type === "lead.stage_changed").map((a) => a.payload)).toContainEqual(
      expect.objectContaining({ from: "visit_booked", to: "contacted" }),
    );
    const audit = await db.select().from(t.auditLog).where(eq(t.auditLog.entityId, lead.id));
    expect(audit.filter((a) => a.action === "lead.stage_changed").map((a) => a.changes)).toContainEqual(
      expect.objectContaining({ from: "visit_booked", to: "contacted" }),
    );
  });

  it("stays visit_booked while another visit is still booked, and books again after a cancel", async () => {
    const { visit, stage } = await leadVisit("Lead Two Visits");
    const first = await visit("2026-03-04", "09:00");
    const second = await visit("2026-03-05", "09:00");
    await setAppointmentStatus(team.receptionist, first.id, "cancelled");
    expect(await stage()).toBe("visit_booked");
    await setAppointmentStatus(team.receptionist, second.id, "cancelled");
    expect(await stage()).toBe("contacted");
    await visit("2026-03-06", "09:00");
    expect(await stage()).toBe("visit_booked");
  });

  it("still moves the lead to attended when a wrong no-show is corrected", async () => {
    const { visit, stage } = await leadVisit("Lead Corrected");
    const appointment = await visit("2026-01-14", "10:00");
    await setAppointmentStatus(team.receptionist, appointment.id, "no_show");
    expect(await stage()).toBe("contacted");
    await setAppointmentStatus(team.receptionist, appointment.id, "attended");
    expect(await stage()).toBe("attended");
  });

  it.each([
    ["new", "10:00"],
    ["contacted", "11:00"],
    ["attended", "12:00"],
    ["converted", "13:00"],
    ["lost", "14:00"],
  ] as const)("leaves a lead in stage %s alone", async (other, time) => {
    const { lead, visit, stage } = await leadVisit(`Lead ${other}`);
    const appointment = await visit("2026-03-09", time);
    await db
      .update(t.leads)
      .set({ stage: other, lostReason: other === "lost" ? "unreachable" : null })
      .where(eq(t.leads.id, lead.id));
    await setAppointmentStatus(team.receptionist, appointment.id, "cancelled");
    expect(await stage()).toBe(other);
  });
});

describe("recall", () => {
  it("lists by month, moves forward after the visit and leaves archived patients out", async () => {
    const own = (await createPatient(team.receptionist, { firstName: "Recall", lastName: "Due" })).id;
    await saveRecall(team.hygienist, own, { type: "hygiene", intervalMonths: 6, dueOn: "2026-01-10" });
    const list = async (view: "overdue" | "month", month?: string) =>
      (await listRecall(team.hygienist, { view, month })).map((row) => row.patient.id);
    expect(await list("overdue")).toEqual([own]);
    expect(await list("month")).toEqual([own]);
    const { appointment } = await book({
      patientId: own,
      type: "recall",
      professionalId: team.hygienist.actor.userId!,
      day: "2026-01-14",
      time: "15:00",
    });
    expect((await listRecall(team.hygienist, { view: "overdue" }))[0]!.nextVisitAt).toEqual(
      appointment.startsAt,
    );
    await setAppointmentStatus(team.receptionist, appointment.id, "attended");
    expect(await list("overdue")).toEqual([]);
    expect(await list("month", "2026-07")).toEqual([own]);
  });

  it("finds patients with no visit in a year", async () => {
    const own = (await createPatient(team.receptionist, { firstName: "Long", lastName: "Gone" })).id;
    await db.insert(t.appointments).values({
      clinicId: team.clinic.id,
      patientId: own,
      chairId: team.chair.id,
      professionalId: team.dentist.actor.userId!,
      type: "treatment",
      status: "attended",
      startsAt: new Date("2024-12-01T09:00:00Z"),
      endsAt: new Date("2024-12-01T10:00:00Z"),
    });
    expect((await listLapsed(team.receptionist)).map((row) => row.patient.id)).toEqual([own]);
    await refuses(listLapsed(team.dpo), "forbidden");
  });
});

describe("tasks", () => {
  it("belong to a person or to a role's queue", async () => {
    await createTask(team.receptionist, { title: "Mine", dueOn: "2026-01-14" });
    const queued = await createTask(team.receptionist, {
      title: "For coordinators",
      dueOn: "2026-01-13",
      assignee: "role:coordinator",
    });
    const mine = await listTasks(team.coordinator, { owner: "mine", due: "overdue", page: 1 });
    expect(mine.rows.map((row) => row.task.title)).toEqual(["For coordinators"]);
    await postponeTask(team.coordinator, queued.id, "2026-01-16");
    expect((await listTasks(team.coordinator, { owner: "mine", due: "week", page: 1 })).total).toBe(1);
    await completeTask(team.coordinator, queued.id, "Reached, wants a call on Monday");
    await refuses(completeTask(team.coordinator, queued.id, ""), "status_not_allowed");
    expect(
      (await listTasks(team.coordinator, { owner: "mine", due: "done", page: 1 })).rows[0]!.task.outcome,
    ).toContain("Monday");
  });

  it("tells someone with none of their own how many the team has in the tab", async () => {
    const own = await makeTeam(db);
    const filters = { due: "later", page: 1 } as const;
    const empty = await listTasks(own.coordinator, { ...filters, owner: "mine" });
    expect([empty.rows.length, empty.team?.later]).toEqual([0, 0]);

    await createTask(own.receptionist, { title: "Call back later", dueOn: "2026-03-02" });
    const one = await listTasks(own.coordinator, { ...filters, owner: "mine" });
    const everyone = await listTasks(own.coordinator, { ...filters, owner: "all" });
    expect([one.rows.length, one.counts.later, one.team?.later]).toEqual([0, 0, 1]);
    expect(everyone.counts.later).toBe(1);
    expect(everyone.team).toBeNull();

    await createTask(own.receptionist, { title: "Send the X-ray later", dueOn: "2026-03-03" });
    expect((await listTasks(own.coordinator, { ...filters, owner: "mine" })).team?.later).toBe(2);

    const scoped = await listTasks(own.external, { ...filters, owner: "mine" });
    expect(scoped.team?.later).toBe(0);
    await createTask(own.external, {
      title: "Check the splint later",
      dueOn: "2026-03-04",
      assignee: "role:hygienist",
    });
    const created = await listTasks(own.external, { ...filters, owner: "mine" });
    expect([created.counts.later, created.team?.later]).toEqual([0, 1]);
    expect(created.team?.later).toBe(
      (await listTasks(own.external, { ...filters, owner: "all" })).counts.later,
    );

    const other = await makeTeam(db);
    await createTask(other.receptionist, { title: "Another clinic later", dueOn: "2026-03-05" });
    expect((await listTasks(own.coordinator, { ...filters, owner: "mine" })).team?.later).toBe(3);
  });

  it("points at the team only from an open Mine tab with none of my own", async () => {
    const own = await makeTeam(db);
    await createTask(own.receptionist, { title: "Team only later", dueOn: "2026-03-02" });
    await createTask(own.coordinator, { title: "Done by me", dueOn: "2026-03-02" }).then((task) =>
      completeTask(own.coordinator, task.id, "Called"),
    );
    const shown = async (filters: TaskFilters) =>
      teamOnlyCount(filters, await listTasks(own.coordinator, filters));
    expect(await shown({ owner: "mine", due: "later", page: 1 })).toBe(1);
    expect(await shown({ owner: "mine", due: "today", page: 1 })).toBe(0);
    expect(await shown({ owner: "all", due: "later", page: 1 })).toBe(0);
    expect(await shown({ owner: "mine", due: "done", page: 1 })).toBe(0);

    await createTask(own.coordinator, { title: "Mine later", dueOn: "2026-03-03" });
    expect(await shown({ owner: "mine", due: "later", page: 1 })).toBe(0);
    expect(await shown({ owner: "mine", due: "later", page: 5 })).toBe(0);
  });
});

describe("notes and timeline", () => {
  it("leaves clinical notes out completely for roles that may not read them", async () => {
    const own = (await createPatient(team.receptionist, { firstName: "Note", lastName: "Owner" })).id;
    await addNote(team.receptionist, { patientId: own }, { kind: "commercial", body: "Prefers mornings" });
    await addNote(team.dentist, { patientId: own }, { kind: "clinical", body: "Periapical lesion on 36" });
    const seen = await timeline(team.receptionist, { patientId: own });
    expect(JSON.stringify(seen)).toContain("Prefers mornings");
    expect(JSON.stringify(seen)).not.toContain("clinical");
    expect(JSON.stringify(seen)).not.toContain("Periapical");
    await refuses(patientNotes(team.receptionist, own, "clinical"), "forbidden");
    await refuses(patientNotes(team.owner, own, "clinical"), "forbidden");
  });

  it("logs every read of a clinical note, never its text", async () => {
    const own = (await createPatient(team.receptionist, { firstName: "Logged", lastName: "Read" })).id;
    await addNote(team.dentist, { patientId: own }, { kind: "clinical", body: "Secret finding" });
    await patientNotes(team.dentist, own, "clinical");
    await timeline(team.dentist, { patientId: own });
    const rows = await db.select().from(t.auditLog).where(eq(t.auditLog.patientId, own));
    expect(rows.filter((row) => row.action === "clinical_notes.read")).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain("Secret finding");
  });

  it("orders by when things happened and pages without gaps", async () => {
    const own = (await createPatient(team.receptionist, { firstName: "Many", lastName: "Events" })).id;
    for (let i = 0; i < 25; i++)
      await addNote(
        at(team.receptionist, new Date(Date.UTC(2026, 0, 15, 10, i)).toISOString()),
        { patientId: own },
        { kind: "commercial", body: `n${i}` },
      );
    const first = await timeline(team.receptionist, { patientId: own });
    const second = await timeline(team.receptionist, { patientId: own }, 2);
    expect([first.items.length, first.hasMore, second.items.length, second.hasMore]).toEqual([
      20,
      true,
      6,
      false,
    ]);
    expect(first.items[0]!.body).toBe("n24");
    expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(26);
  });
});

describe("day columns", () => {
  it("keep the visits of a room or professional that was switched off", async () => {
    const other = await makeTeam(db);
    const patient = await createPatient(other.receptionist, { firstName: "Column", lastName: "Patient" });
    const dentistId = other.dentist.actor.userId!;
    const slot = {
      patientId: patient.id,
      type: "treatment" as const,
      day: "2026-03-10",
      durationMinutes: 30,
    };
    await bookAppointment(other.receptionist, {
      ...slot,
      chairId: other.chair.id,
      professionalId: dentistId,
      time: "10:00",
    });
    await bookAppointment(other.receptionist, {
      ...slot,
      chairId: other.chair2.id,
      professionalId: other.external.actor.userId!,
      time: "10:00",
    });
    await saveChair(other.manager, other.chair.id, { name: "Room 1", isActive: false });
    await setUserActive(other.manager, dentistId, false);

    const [chairs, professionals, shown] = await Promise.all([
      listChairs(other.receptionist),
      listProfessionals(other.receptionist),
      listAppointments(other.receptionist, { from: "2026-03-10", to: "2026-03-10" }),
    ]);
    const rooms = withVisitHolders(chairs, shown, (item) => item.chair);
    expect(rooms.map((room) => [room.name, room.inactive])).toEqual([
      ["Room 2", false],
      ["Room 1", true],
    ]);
    const people = withVisitHolders(professionals, shown, (item) => item.professional);
    expect(people.filter((person) => person.inactive).map((person) => person.id)).toEqual([dentistId]);
    expect(people.at(-1)!.id).toBe(dentistId);
    expect(shown.every((item) => people.some((person) => person.id === item.professional.id))).toBe(true);

    // A day with no visit of theirs looks as before.
    expect(withVisitHolders(chairs, [], (item) => item.chair)).toEqual([{ ...chairs[0], inactive: false }]);
  });
});

describe("a call to give a new date after a cancel", () => {
  const cancelled = async (
    over: Partial<AppointmentInput> & { day: string; time: string },
    status: "cancelled" | "late_cancelled" = "cancelled",
    ctx = team.receptionist,
  ) => {
    const { appointment } = await book(over, ctx);
    const result = await setAppointmentStatus(ctx, appointment.id, status);
    return { appointment, result };
  };
  const newPatient = async (firstName: string) =>
    (await createPatient(team.receptionist, { firstName, lastName: "Cancels" })).id;
  const callsFor = (appointmentId: string) =>
    db.select().from(t.tasks).where(eq(t.tasks.appointmentId, appointmentId));
  const row = async (id: string) =>
    (await db.select().from(t.appointments).where(eq(t.appointments.id, id)))[0]!;

  it("is offered only for a cancelled visit of someone with nothing else booked", async () => {
    const own = await newPatient("Offer");
    const other = await newPatient("Other");
    const { appointment } = await cancelled({ patientId: own, day: "2026-04-01", time: "09:00" });
    expect(await rebookCallOffer(team.receptionist, await row(appointment.id))).toBe(true);

    // Another patient's live visit does not count.
    await book({ patientId: other, day: "2026-04-02", time: "09:00" });
    expect(await rebookCallOffer(team.receptionist, await row(appointment.id))).toBe(true);

    // The same patient booked again, even for today, does.
    const again = (await book({ patientId: own, day: "2026-01-14", time: "11:00", chairId: team.chair2.id }))
      .appointment;
    expect(await rebookCallOffer(team.receptionist, await row(appointment.id))).toBe(false);
    await setAppointmentStatus(team.receptionist, again.id, "confirmed");
    expect(await rebookCallOffer(team.receptionist, await row(appointment.id))).toBe(false);
    // A visit that is not cancelled offers nothing.
    expect(await rebookCallOffer(team.receptionist, await row(again.id))).toBe(false);
  });

  it("uses the lead when the visit has no patient, and needs both permissions", async () => {
    const lead = await createLead(team.receptionist, {
      name: "Rebook Lead",
      phone: "633445566",
      source: "referral",
    });
    const visit = {
      patientId: null,
      leadId: lead.id,
      type: "first_visit_free" as const,
      durationMinutes: 30,
    };
    const { appointment } = await cancelled({ ...visit, day: "2026-04-06", time: "09:00" });
    const cancelledRow = await row(appointment.id);
    expect(await rebookCallOffer(team.receptionist, cancelledRow)).toBe(true);
    expect(await rebookCallOffer(team.hygienist, cancelledRow)).toBe(true);
    const assistant = ctxFor(db, team.clinic, await makeUser(db, team.clinic, ["assistant"]));
    expect(await rebookCallOffer(assistant, cancelledRow)).toBe(false);
    expect(await rebookCallOffer(team.external, cancelledRow)).toBe(false);
    await book({ ...visit, day: "2026-04-07", time: "09:00" });
    expect(await rebookCallOffer(team.receptionist, cancelledRow)).toBe(false);
  });

  it("is offered by setAppointmentStatus right after a cancel only", async () => {
    const own = await newPatient("Status");
    const { result } = await cancelled({ patientId: own, day: "2026-04-08", time: "09:00" });
    expect(result).toEqual({ offerCall: true });
    const { appointment } = await book({ patientId: own, day: "2026-04-09", time: "09:00" });
    expect(await setAppointmentStatus(team.receptionist, appointment.id, "confirmed")).toEqual({
      offerCall: false,
    });

    const busy = await newPatient("Busy");
    await book({ patientId: busy, day: "2026-04-10", time: "11:00" });
    const late = await cancelled(
      { patientId: busy, day: "2026-04-10", time: "09:00", chairId: team.chair2.id },
      "late_cancelled",
      team.hygienist,
    );
    expect(late.result).toEqual({ offerCall: false });
  });

  it("leaves one phone call for the reception queue tomorrow, titled in the clinic's language", async () => {
    const own = await newPatient("Spanish");
    const { appointment } = await cancelled({ patientId: own, day: "2026-04-13", time: "09:00" });
    const { task, created } = await leaveRebookCall(team.receptionist, appointment.id);
    expect(created).toBe(true);
    expect(task).toMatchObject({
      clinicId: team.clinic.id,
      title: "Llamar para dar otra cita",
      channel: "phone",
      dueOn: "2026-01-15",
      status: "open",
      assigneeRole: "receptionist",
      assigneeId: null,
      patientId: own,
      leadId: null,
      planId: null,
      appointmentId: appointment.id,
      cadenceTrigger: null,
      createdBy: team.receptionist.actor.userId,
    });
    const audit = await db.select().from(t.auditLog).where(eq(t.auditLog.entityId, task.id));
    expect(audit.map((entry) => entry.action)).toEqual(["task.created"]);
    expect(await rebookCallOffer(team.receptionist, await row(appointment.id))).toBe(false);

    // An English clinic gets English, even for a person who reads the app in Spanish.
    const english = await makeTeam(db, { defaultLocale: "en" });
    const reader = ctxFor(
      db,
      english.clinic,
      await makeUser(db, english.clinic, ["receptionist"], { locale: "es-ES" }),
    );
    const lead = await createLead(reader, { name: "English Lead", phone: "644556677", source: "referral" });
    const patient = (await createPatient(reader, { firstName: "English", lastName: "Patient" })).id;
    const { appointment: visit } = await bookAppointment(reader, {
      patientId: patient,
      leadId: lead.id,
      chairId: english.chair.id,
      professionalId: english.dentist.actor.userId!,
      type: "treatment",
      day: "2026-04-14",
      time: "09:00",
      durationMinutes: 30,
    });
    await setAppointmentStatus(reader, visit.id, "late_cancelled");
    const left = await leaveRebookCall(reader, visit.id);
    expect(left.task).toMatchObject({
      title: "Call to give a new date",
      patientId: patient,
      leadId: lead.id,
      appointmentId: visit.id,
      createdBy: reader.actor.userId,
    });
  });

  it("never leaves two calls for one visit", async () => {
    const own = await newPatient("Twice");
    const { appointment } = await cancelled({ patientId: own, day: "2026-04-15", time: "09:00" });
    const first = await leaveRebookCall(team.receptionist, appointment.id);
    const second = await leaveRebookCall(team.receptionist, appointment.id);
    expect([first.created, second.created, second.task.id]).toEqual([true, false, first.task.id]);
    expect(await callsFor(appointment.id)).toHaveLength(1);

    const other = await newPatient("Together");
    const { appointment: visit } = await cancelled({ patientId: other, day: "2026-04-15", time: "11:00" });
    const both = await Promise.all([
      leaveRebookCall(team.receptionist, visit.id),
      leaveRebookCall(team.coordinator, visit.id),
    ]);
    expect(both.map((result) => result.created).sort()).toEqual([false, true]);
    expect(both[0].task.id).toBe(both[1].task.id);
    expect((await callsFor(visit.id)).filter((task) => task.status !== "cancelled")).toHaveLength(1);
  });

  it("refuses who may not, other clinics, visits not cancelled and people booked again", async () => {
    const own = await newPatient("Refused");
    const { appointment } = await cancelled({ patientId: own, day: "2026-04-16", time: "09:00" });
    const assistant = ctxFor(db, team.clinic, await makeUser(db, team.clinic, ["assistant"]));
    await refuses(leaveRebookCall(assistant, appointment.id), "forbidden");
    await refuses(leaveRebookCall(team.external, appointment.id), "forbidden");
    const noTasks = {
      ...team.receptionist,
      actor: {
        ...team.receptionist.actor,
        permissions: new Set([...team.receptionist.actor.permissions].filter((p) => p !== "tasks:write")),
      },
    };
    await refuses(leaveRebookCall(noTasks, appointment.id), "forbidden");
    const other = await makeTeam(db);
    await refuses(leaveRebookCall(other.receptionist, appointment.id), "not_found");

    const { appointment: live } = await book({ patientId: own, day: "2026-04-17", time: "09:00" });
    await refuses(leaveRebookCall(team.receptionist, live.id), "status_not_allowed");
    await refuses(leaveRebookCall(team.receptionist, appointment.id), "has_live_visit");
    expect(await callsFor(appointment.id)).toEqual([]);
    expect(await callsFor(live.id)).toEqual([]);
  });

  it("is closed by itself once the person is booked again", async () => {
    const own = await newPatient("Rebooked");
    const other = await newPatient("Waiting");
    const { appointment } = await cancelled({ patientId: own, day: "2026-04-20", time: "09:00" });
    const { appointment: otherVisit } = await cancelled({
      patientId: other,
      day: "2026-04-20",
      time: "11:00",
    });
    const call = (await leaveRebookCall(team.receptionist, appointment.id)).task;
    const otherCall = (await leaveRebookCall(team.receptionist, otherVisit.id)).task;
    const manual = await createTask(team.receptionist, {
      title: "Send the invoice",
      dueOn: "2026-01-16",
      patientId: own,
    });
    await book({ patientId: own, day: "2026-04-21", time: "09:00" });
    const status = async (id: string) =>
      (await db.select().from(t.tasks).where(eq(t.tasks.id, id))).map((task) => task.status);
    expect(await status(call.id)).toEqual(["cancelled"]);
    expect(await status(otherCall.id)).toEqual(["open"]);
    expect(await status(manual.id)).toEqual(["open"]);

    const lead = await createLead(team.receptionist, {
      name: "Rebooked Lead",
      phone: "655667788",
      source: "referral",
    });
    const visit = {
      patientId: null,
      leadId: lead.id,
      type: "first_visit_free" as const,
      durationMinutes: 30,
    };
    const { appointment: leadVisit } = await cancelled({ ...visit, day: "2026-04-22", time: "09:00" });
    const leadCall = (await leaveRebookCall(team.receptionist, leadVisit.id)).task;
    await book({ ...visit, day: "2026-04-23", time: "09:00" });
    expect(await status(leadCall.id)).toEqual(["cancelled"]);
  });

  it("keeps the part of the day that suits on the cancelled visit and in the audit", async () => {
    const own = await newPatient("Afternoon");
    const { appointment } = await cancelled({ patientId: own, day: "2026-05-04", time: "09:00" });
    const { task } = await leaveRebookCall(team.receptionist, appointment.id, "afternoon");
    expect((await row(appointment.id)).preferredDayPart).toBe("afternoon");
    const [audit] = await db.select().from(t.auditLog).where(eq(t.auditLog.entityId, task.id));
    expect(audit).toMatchObject({ action: "task.created", changes: { dayPart: "afternoon" } });

    // Saying nothing means any part of the day.
    const other = await newPatient("Whenever");
    const { appointment: visit } = await cancelled(
      { patientId: other, day: "2026-05-04", time: "11:00" },
      "late_cancelled",
    );
    await leaveRebookCall(team.receptionist, visit.id);
    expect((await row(visit.id)).preferredDayPart).toBe("any");
  });

  it("keeps the first choice when the call is left again", async () => {
    const own = await newPatient("Morning");
    const { appointment } = await cancelled({ patientId: own, day: "2026-05-05", time: "09:00" });
    const first = await leaveRebookCall(team.receptionist, appointment.id, "morning");
    const before = await row(appointment.id);
    const second = await leaveRebookCall(team.coordinator, appointment.id, "afternoon");
    expect(second.created).toBe(false);
    expect(await row(appointment.id)).toEqual(before);
    expect(before.preferredDayPart).toBe("morning");
    expect(await callsFor(appointment.id)).toEqual([first.task]);
  });

  it("refuses a part of the day it does not offer, and who may not cancel visits", async () => {
    const own = await newPatient("Evening");
    const { appointment } = await cancelled({ patientId: own, day: "2026-05-06", time: "09:00" });
    await expect(leaveRebookCall(team.receptionist, appointment.id, "evening")).rejects.toBeInstanceOf(
      z.ZodError,
    );
    const assistant = ctxFor(db, team.clinic, await makeUser(db, team.clinic, ["assistant"]));
    await refuses(leaveRebookCall(assistant, appointment.id, "morning"), "forbidden");
    expect((await row(appointment.id)).preferredDayPart).toBeNull();
    expect(await callsFor(appointment.id)).toEqual([]);
  });

  it("shows the part of the day in Tasks only for calls that have one", async () => {
    const own = await makeTeam(db);
    const reception = own.receptionist;
    const visit = async (firstName: string, time: string) => {
      const patient = (await createPatient(reception, { firstName, lastName: "Tasks" })).id;
      const { appointment } = await bookAppointment(reception, {
        patientId: patient,
        chairId: own.chair.id,
        professionalId: own.dentist.actor.userId!,
        type: "treatment",
        day: "2026-05-11",
        time,
        durationMinutes: 30,
      });
      await setAppointmentStatus(reception, appointment.id, "cancelled");
      return { patient, appointment };
    };
    const chosen = await visit("Chosen", "09:00");
    const call = (await leaveRebookCall(reception, chosen.appointment.id, "morning")).task;
    // A call left before the part of the day was asked for.
    const older = await visit("Older", "10:00");
    const olderCall = (await leaveRebookCall(reception, older.appointment.id)).task;
    await db
      .update(t.appointments)
      .set({ preferredDayPart: null })
      .where(eq(t.appointments.id, older.appointment.id));
    const manual = await createTask(reception, {
      title: "Send the invoice",
      dueOn: "2026-01-15",
      patientId: chosen.patient,
    });

    const { rows } = await listTasks(reception, { owner: "all", due: "week", page: 1 });
    const dayPart = (id: string) => rows.find((row) => row.task.id === id)?.preferredDayPart;
    expect([dayPart(call.id), dayPart(olderCall.id), dayPart(manual.id)]).toEqual(["morning", null, null]);
    expect(rows).toHaveLength(3);
  });

  it("is refused by the database on a visit that is not cancelled, or with an unknown value", async () => {
    const constraint = async (run: Promise<unknown>) =>
      pgError(
        await run.then(
          () => null,
          (e: unknown) => e,
        ),
      )?.constraint;
    const { appointment: live } = await book({ day: "2026-05-07", time: "09:00" });
    const set = (id: string, value: string) =>
      db.execute(sql`update appointments set preferred_day_part = ${value} where id = ${id}`);
    expect(await constraint(set(live.id, "morning"))).toBe("appointments_day_part_ck");
    const { appointment } = await cancelled({ day: "2026-05-07", time: "11:00" });
    expect(await constraint(set(appointment.id, "evening"))).toBe("appointments_day_part_ck");
    await set(appointment.id, "morning");
    expect((await row(appointment.id)).preferredDayPart).toBe("morning");
  });
});

describe("a reason for a cancel", () => {
  const visit = async (firstName: string, day: string, time = "09:00") => {
    const own = (await createPatient(team.receptionist, { firstName, lastName: "Reason" })).id;
    return { patientId: own, appointment: (await book({ patientId: own, day, time })).appointment };
  };
  const row = async (id: string) =>
    (await db.select().from(t.appointments).where(eq(t.appointments.id, id)))[0]!;
  const failure = (run: Promise<unknown>) =>
    run.then(
      () => null,
      (e: unknown) => pgError(e),
    );

  it("is stored with the cancel and goes into the history and the audit", async () => {
    const { patientId: own, appointment } = await visit("Ill", "2026-05-04");
    await setAppointmentStatus(team.receptionist, appointment.id, "cancelled", "illness");
    expect((await row(appointment.id)).cancelReason).toBe("illness");
    const { items } = await timeline(team.receptionist, { patientId: own });
    const event = items.find((item) => item.type === "appointment.status_changed");
    expect(event?.payload).toMatchObject({ to: "cancelled", reason: "illness" });
    const [audit] = await db
      .select()
      .from(t.auditLog)
      .where(
        and(eq(t.auditLog.entityId, appointment.id), eq(t.auditLog.action, "appointment.status_changed")),
      );
    expect(audit!.changes).toMatchObject({ reason: "illness" });

    const late = await visit("Late", "2026-05-04", "11:00");
    await setAppointmentStatus(team.hygienist, late.appointment.id, "late_cancelled", "work");
    expect(await row(late.appointment.id)).toMatchObject({ status: "late_cancelled", cancelReason: "work" });
  });

  it("is optional: none, or an empty one, stores nothing", async () => {
    const { patientId: own, appointment } = await visit("NoReason", "2026-05-05");
    await setAppointmentStatus(team.receptionist, appointment.id, "cancelled");
    expect((await row(appointment.id)).cancelReason).toBeNull();
    const { items } = await timeline(team.receptionist, { patientId: own });
    expect(items.find((item) => item.type === "appointment.status_changed")?.payload).not.toHaveProperty(
      "reason",
    );
    const empty = await visit("EmptyReason", "2026-05-05", "11:00");
    await setAppointmentStatus(team.receptionist, empty.appointment.id, "late_cancelled", "");
    expect(await row(empty.appointment.id)).toMatchObject({ status: "late_cancelled", cancelReason: null });
  });

  it("is refused with any other status, when unknown, and from who may not change the agenda", async () => {
    const { appointment } = await visit("Refused", "2026-05-06");
    await refuses(setAppointmentStatus(team.receptionist, appointment.id, "confirmed", "illness"), "invalid");
    await expect(
      setAppointmentStatus(team.receptionist, appointment.id, "cancelled", "boredom"),
    ).rejects.toThrow();
    const assistant = ctxFor(db, team.clinic, await makeUser(db, team.clinic, ["assistant"]));
    await refuses(setAppointmentStatus(assistant, appointment.id, "cancelled", "illness"), "forbidden");
    expect(await row(appointment.id)).toMatchObject({ status: "booked", cancelReason: null });
  });

  it("does not change the offer of a call to give a new date", async () => {
    const withReason = await visit("OfferWith", "2026-05-12");
    expect(
      await setAppointmentStatus(team.receptionist, withReason.appointment.id, "cancelled", "price"),
    ).toEqual({
      offerCall: true,
    });
    const without = await visit("OfferWithout", "2026-05-12", "11:00");
    expect(await setAppointmentStatus(team.receptionist, without.appointment.id, "cancelled")).toEqual({
      offerCall: true,
    });
  });

  it("is refused by the database on a visit that is not cancelled, or outside the list", async () => {
    const { appointment } = await visit("Database", "2026-05-08");
    const set = (reason: string) =>
      db.execute(sql`update appointments set cancel_reason = ${reason} where id = ${appointment.id}`);
    expect((await failure(set("illness")))?.constraint).toBe("appointments_cancel_reason_ck");
    await setAppointmentStatus(team.receptionist, appointment.id, "cancelled");
    expect((await failure(set("boredom")))?.constraint).toBe("appointments_cancel_reason_ck");
    await expect(set("clinic")).resolves.toBeTruthy();
  });

  it("goes into the patient's data export", async () => {
    const { patientId: own, appointment } = await visit("Export", "2026-05-11");
    await setAppointmentStatus(team.receptionist, appointment.id, "cancelled", "patient_request");
    const data = await exportPatient(team.manager, own);
    expect(data.appointments.map((a) => a.cancelReason)).toEqual(["patient_request"]);
  });
});
