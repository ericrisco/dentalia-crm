import { and, asc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChain } from "@/server/audit";
import { type Database, t } from "@/server/db";
import { pgError } from "@/server/errors";
import { createPatient, openPatient, recordConsent, updatePatient } from "@/server/modules/patients";
import { addNote } from "@/server/modules/timeline";
import { exportPatient, listAudit, patientAccessReport } from "@/server/modules/records";
import { makeTeam, testDatabase } from "../support/db";
import { refuses } from "../support/expect";

let db: Database;
let team: Awaited<ReturnType<typeof makeTeam>>;
const code = (run: Promise<unknown>) =>
  run.then(
    () => null,
    (error: unknown) => pgError(error)?.code,
  );
/** A superuser can switch triggers off. The chain is what reveals it. */
const tamper = (statement: ReturnType<typeof sql>) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`alter table audit_log disable trigger user`);
    await tx.execute(statement);
    await tx.execute(sql`alter table audit_log enable trigger user`);
  });

beforeAll(async () => {
  db = await testDatabase();
  team = await makeTeam(db);
});

describe("audit log", () => {
  it("records a change with the person, the patient and the fields that changed", async () => {
    const patient = await createPatient(team.receptionist, {
      firstName: "Lucía",
      lastName: "Prado",
      phone: "612000001",
    });
    await updatePatient(team.receptionist, patient.id, {
      firstName: "Lucía",
      lastName: "Prado Gil",
      phone: "612000001",
    });
    const rows = await db
      .select()
      .from(t.auditLog)
      .where(eq(t.auditLog.patientId, patient.id))
      .orderBy(asc(t.auditLog.seq));
    expect(rows.map((row) => row.action)).toEqual(["patient.created", "patient.updated"]);
    expect(rows[1]).toMatchObject({
      actorType: "user",
      actorId: team.receptionist.actor.userId,
      changes: { lastName: { from: "Prado", to: "Prado Gil" } },
    });
  });

  it("rolls back together with the change it describes", async () => {
    const before = await db.$count(t.auditLog);
    await refuses(
      createPatient(team.receptionist, {
        firstName: "A",
        lastName: "B",
        referrerPatientId: "0198b1b0-0000-7000-8000-000000000000",
      }),
      "not_found",
    );
    expect(await db.$count(t.auditLog)).toBe(before);
  });

  it("cannot be updated, deleted or truncated", async () => {
    expect(await code(db.execute(sql`update audit_log set action = 'x'`))).toBe("23001");
    expect(await code(db.execute(sql`delete from audit_log`))).toBe("23001");
    expect(await code(db.execute(sql`truncate audit_log`))).toBe("23001");
  });

  it("keeps consent history append-only as well", async () => {
    const patient = await createPatient(team.receptionist, { firstName: "Consent", lastName: "Case" });
    await recordConsent(team.receptionist, patient.id, {
      kind: "marketing_email",
      granted: true,
      wording: "I agree to receive news by email.",
      channel: "in_person",
    });
    expect(await code(db.execute(sql`update patient_consents set granted = false`))).toBe("23001");
    expect(await code(db.execute(sql`delete from patient_consents`))).toBe("23001");
  });

  it("detects a row altered or removed behind the application's back", async () => {
    const other = await makeTeam(db);
    for (const name of ["One", "Two", "Three"])
      await createPatient(other.owner, { firstName: name, lastName: "Chain" });
    const chain = () => verifyAuditChain(db, other.clinic.id);
    expect(await chain()).toEqual({ ok: true, rows: 3 });
    const row = and(eq(t.auditLog.clinicId, other.clinic.id), eq(t.auditLog.seq, 2));
    const [original] = await db.select().from(t.auditLog).where(row);
    await tamper(sql`update audit_log set action = 'patient.viewed' where id = ${original!.id}`);
    expect(await chain()).toEqual({ ok: false, rows: 1, brokenAtSeq: 2 });
    await tamper(sql`update audit_log set action = ${original!.action} where id = ${original!.id}`);
    expect((await chain()).ok).toBe(true);
    await tamper(sql`delete from audit_log where id = ${original!.id}`);
    expect(await chain()).toEqual({ ok: false, rows: 1, brokenAtSeq: 2 });
  });

  it("keeps one unbroken chain when many people write at once", async () => {
    const busy = await makeTeam(db);
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        createPatient(busy.receptionist, { firstName: `P${i}`, lastName: "Busy" }),
      ),
    );
    expect(await verifyAuditChain(db, busy.clinic.id)).toEqual({ ok: true, rows: 12 });
  });
});

describe("who saw this record", () => {
  it("answers per person, and only for those allowed to ask", async () => {
    const patient = await createPatient(team.receptionist, { firstName: "Seen", lastName: "Often" });
    await openPatient(team.dentist, patient.id);
    await openPatient(team.dentist, patient.id);
    const report = await patientAccessReport(team.dpo, patient.id);
    expect(report.find((row) => row.actor === team.dentist.actor.name)).toMatchObject({
      reads: "2",
      writes: "0",
    });
    await refuses(patientAccessReport(team.receptionist, patient.id), "forbidden");
    await refuses(listAudit(team.dentist, {}), "forbidden");
  });

  it("writes an audit row when a patient's data is exported, and says what was left out", async () => {
    const patient = await createPatient(team.receptionist, {
      firstName: "Export",
      lastName: "Me",
      nationalId: "00000000T",
    });
    await addNote(team.dentist, { patientId: patient.id }, { kind: "clinical", body: "Caries on 16." });
    await addNote(
      team.dentist,
      { patientId: patient.id },
      { kind: "clinical", body: "Seems anxious.", isSubjective: true },
    );
    const byManager = await exportPatient(team.manager, patient.id);
    expect(byManager.clinicalNotes).toEqual([]);
    expect(byManager.omitted).toEqual({ clinicalNotes: 2, subjectiveAnnotations: 1 });
    expect(JSON.stringify(byManager)).not.toContain("nationalIdHash");
    const byDentist = await exportPatient(team.dentist, patient.id);
    expect(byDentist.clinicalNotes.map((note) => note.body)).toEqual(["Caries on 16."]);
    await refuses(exportPatient(team.receptionist, patient.id), "forbidden");
    const { rows } = await listAudit(team.dpo, { patient: patient.id, action: "patient.exported" });
    expect(rows).toHaveLength(2);
  });
});
