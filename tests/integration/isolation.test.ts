import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { type Ctx } from "@/server/context";
import { type Database, t } from "@/server/db";
import { type ErrorCode, pgError } from "@/server/errors";
import {
  bookAppointment,
  getAppointment,
  listAppointments,
  setAppointmentStatus,
} from "@/server/modules/agenda";
import { saveProcedure, setPrice } from "@/server/modules/catalogue";
import { moveChair } from "@/server/modules/clinic";
import { convertLead, createLead, getLead, listLeads, logContact, moveLead } from "@/server/modules/leads";
import {
  createPatient,
  findDuplicates,
  listPatients,
  openPatient,
  searchPatients,
  updatePatient,
} from "@/server/modules/patients";
import { createPlan, getPlan, movePlan, recordPayment, saveLine } from "@/server/modules/plans";
import { exportClinic, exportPatient } from "@/server/modules/records";
import { saveRecall } from "@/server/modules/recall";
import { completeTask, createTask } from "@/server/modules/tasks";
import { addNote, timeline } from "@/server/modules/timeline";
import { revokeToken } from "@/server/modules/tokens";
import { setUserRoles } from "@/server/modules/users";
import { makeAgent, makeCatalogue, makeTeam, testDatabase } from "../support/db";
import { refuses } from "../support/expect";

let db: Database;
let ours: Awaited<ReturnType<typeof makeTeam>>;
let theirs: Awaited<ReturnType<typeof makeTeam>>;
/** One record of each kind that belongs to the other clinic. */
let foreign: {
  patient: string;
  lead: string;
  plan: string;
  phase: string;
  appointment: string;
  task: string;
  token: string;
  procedure: string;
  list: string;
};

beforeAll(async () => {
  db = await testDatabase();
  [ours, theirs] = await Promise.all([makeTeam(db), makeTeam(db)]);
  const catalogue = await makeCatalogue(db, theirs.clinic);
  const patient = await createPatient(theirs.receptionist, {
    firstName: "Foreign",
    lastName: "Patient",
    phone: "699111222",
  });
  const lead = await createLead(theirs.receptionist, {
    name: "Foreign Lead",
    phone: "699333444",
    source: "phone",
  });
  const plan = await createPlan(theirs.dentist, {
    patientId: patient.id,
    title: "Plan",
    dentistId: theirs.dentist.actor.userId!,
  });
  const detail = await getPlan(theirs.dentist, plan.id);
  const { appointment } = await bookAppointment(theirs.receptionist, {
    patientId: patient.id,
    chairId: theirs.chair.id,
    professionalId: theirs.dentist.actor.userId!,
    type: "treatment",
    day: "2026-01-15",
    time: "10:00",
    durationMinutes: 30,
  });
  const task = await createTask(theirs.receptionist, { title: "Call", dueOn: "2026-01-15" });
  const agent = await makeAgent(db, theirs.owner, ["leads:read"]);
  foreign = {
    patient: patient.id,
    lead: lead.id,
    plan: plan.id,
    phase: detail.version.alternatives[0]!.phases[0]!.id,
    appointment: appointment.id,
    task: task.id,
    token: agent.actor.token!.id,
    procedure: catalogue.filling.id,
    list: catalogue.list.id,
  };
});

describe("a clinic never reaches another clinic's records", () => {
  const cases: [string, (us: typeof ours) => Promise<unknown>][] = [
    ["open a patient", (us) => openPatient(us.owner, foreign.patient)],
    ["edit a patient", (us) => updatePatient(us.owner, foreign.patient, { firstName: "X", lastName: "Y" })],
    ["export a patient", (us) => exportPatient(us.owner, foreign.patient)],
    ["read a timeline", (us) => timeline(us.owner, { patientId: foreign.patient })],
    [
      "write a note",
      (us) => addNote(us.dentist, { patientId: foreign.patient }, { kind: "clinical", body: "x" }),
    ],
    [
      "set a recall",
      (us) =>
        saveRecall(us.owner, foreign.patient, { type: "hygiene", intervalMonths: 6, dueOn: "2026-06-01" }),
    ],
    ["read a lead", (us) => getLead(us.owner, foreign.lead)],
    ["log a contact", (us) => logContact(us.owner, foreign.lead, { channel: "phone", outcome: "reached" })],
    ["move a lead", (us) => moveLead(us.owner, foreign.lead, { stage: "lost", lostReason: "other" })],
    ["convert a lead", (us) => convertLead(us.owner, foreign.lead, {})],
    ["read a plan", (us) => getPlan(us.owner, foreign.plan)],
    ["move a plan", (us) => movePlan(us.owner, foreign.plan, { stage: "negotiation" })],
    [
      "record a payment",
      (us) =>
        recordPayment(us.owner, foreign.plan, { method: "card", amount: 100, receivedOn: "2026-01-14" }),
    ],
    [
      "plan for a foreign patient",
      (us) =>
        createPlan(us.dentist, {
          patientId: foreign.patient,
          title: "x",
          dentistId: us.dentist.actor.userId!,
        }),
    ],
    ["read an appointment", (us) => getAppointment(us.owner, foreign.appointment)],
    ["change an appointment", (us) => setAppointmentStatus(us.owner, foreign.appointment, "confirmed")],
    ["complete a task", (us) => completeTask(us.owner, foreign.task, "")],
    [
      "task about a foreign patient",
      (us) => createTask(us.owner, { title: "x", dueOn: "2026-01-15", patientId: foreign.patient }),
    ],
    [
      "edit the catalogue",
      (us) =>
        saveProcedure(us.owner, foreign.procedure, {
          code: "AA-1",
          nameEn: "x",
          nameEs: "x",
          specialty: "surgery",
          unit: "mouth",
          durationMinutes: 30,
        }),
    ],
    ["set a price", (us) => setPrice(us.owner, foreign.list, { procedureId: foreign.procedure, price: 1 })],
    ["revoke a token", (us) => revokeToken(us.owner, foreign.token)],
    ["move a chair", (us) => moveChair(us.owner, theirs.chair.id, "down")],
    ["change roles", (us) => setUserRoles(us.owner, theirs.receptionist.actor.userId!, ["owner"])],
  ];
  it.each(cases)("%s", (_name, run) => refuses(run(ours), "not_found"));

  it("lists, searches, duplicates and exports stay inside the clinic", async () => {
    expect((await listPatients(ours.owner, { q: "", page: 1 })).total).toBe(0);
    expect((await listLeads(ours.owner, { q: "", page: 1 })).all).toBe(0);
    expect(await searchPatients(ours.owner, "Foreign")).toEqual([]);
    expect(await findDuplicates(ours.owner, { phone: "699111222", email: null })).toEqual([]);
    expect(await listAppointments(ours.owner, { from: "2026-01-01", to: "2026-01-31" })).toEqual([]);
    expect(JSON.stringify(await exportClinic(ours.owner))).not.toContain(theirs.clinic.id);
  });

  it("the database itself refuses a row that points into another clinic", async () => {
    const insert = db.insert(t.tasks).values({
      clinicId: ours.clinic.id,
      title: "x",
      dueOn: "2026-01-15",
      assigneeRole: "owner",
      patientId: foreign.patient,
    });
    const error = await insert.then(
      () => null,
      (e: unknown) => e,
    );
    expect(pgError(error)).toMatchObject({ code: "23503", constraint: "tasks_patient_fk" });
  });
});

describe("roles", () => {
  const cases: [string, ErrorCode, (us: typeof ours, patientId: string) => Promise<unknown>][] = [
    ["a hygienist cannot read leads", "forbidden", (us) => listLeads(us.hygienist, { q: "", page: 1 })],
    [
      "a hygienist cannot edit a patient's data",
      "forbidden",
      (us, id) => updatePatient(us.hygienist, id, { firstName: "X", lastName: "Y" }),
    ],
    [
      "a receptionist cannot write plans",
      "forbidden",
      (us, id) =>
        createPlan(us.receptionist, { patientId: id, title: "x", dentistId: us.dentist.actor.userId! }),
    ],
    [
      "a receptionist cannot write clinical notes",
      "forbidden",
      (us, id) => addNote(us.receptionist, { patientId: id }, { kind: "clinical", body: "x" }),
    ],
    [
      "an owner without a clinical role cannot write clinical notes",
      "forbidden",
      (us, id) => addNote(us.owner, { patientId: id }, { kind: "clinical", body: "x" }),
    ],
    ["a data protection officer cannot open patients", "forbidden", (us, id) => openPatient(us.dpo, id)],
    ["a manager cannot export the whole clinic", "forbidden", (us) => exportClinic(us.manager)],
    [
      "a plan cannot belong to a hygienist",
      "dentist_required",
      (us, id) =>
        createPlan(us.dentist, { patientId: id, title: "x", dentistId: us.hygienist.actor.userId! }),
    ],
  ];
  it.each(cases)("%s", async (_name, code, run) => {
    const patient = await createPatient(ours.receptionist, { firstName: "Role", lastName: "Case" });
    await refuses(run(ours, patient.id), code);
  });
});

describe("an external dentist", () => {
  let mine: string;
  let notMine: string;
  let external: Ctx;
  beforeAll(async () => {
    external = ours.external;
    mine = (await createPatient(ours.receptionist, { firstName: "Mine", lastName: "Assigned" })).id;
    notMine = (await createPatient(ours.receptionist, { firstName: "Other", lastName: "Hidden" })).id;
    await createPlan(ours.dentist, { patientId: mine, title: "Referred", dentistId: external.actor.userId! });
    await bookAppointment(ours.receptionist, {
      patientId: notMine,
      chairId: ours.chair.id,
      professionalId: ours.dentist.actor.userId!,
      type: "treatment",
      day: "2026-01-16",
      time: "10:00",
      durationMinutes: 30,
    });
  });
  it("sees the patients assigned to them and nobody else", async () => {
    await expect(openPatient(external, mine)).resolves.toBeTruthy();
    await refuses(openPatient(external, notMine), "not_found");
    await refuses(timeline(external, { patientId: notMine }), "not_found");
    const { rows } = await listPatients(external, { q: "", page: 1 });
    expect(rows.map((row) => row.id)).toEqual([mine]);
    expect(await searchPatients(external, "Hidden")).toEqual([]);
  });
  it("sees only their own agenda and plans", async () => {
    expect(await listAppointments(external, { from: "2026-01-01", to: "2026-01-31" })).toEqual([]);
    const plan = await createPlan(ours.dentist, {
      patientId: mine,
      title: "In-house",
      dentistId: ours.dentist.actor.userId!,
    });
    await refuses(getPlan(external, plan.id), "not_found");
    await refuses(
      saveLine(external, plan.id, null, {
        phaseId: foreign.phase,
        procedureId: foreign.procedure,
        priceListId: foreign.list,
      }),
      "not_found",
    );
    await db.delete(t.activities).where(eq(t.activities.planId, plan.id));
  });
});
