import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { fullName } from "@/lib/format";
import { isDay, rangeOf } from "@/lib/time";
import { verifyAuditChain } from "@/server/audit";
import { auditRead, authorize, can, type Ctx } from "@/server/context";
import { t } from "@/server/db";
import * as v from "@/server/validation";
import { findPatient } from "./patients";
import { loadVersion } from "./plans";

/* Audit viewer and data exports: the two answers to "who saw this" and "give me my data". */

export const auditFilters = z.object({
  actor: z.uuid().optional().catch(undefined),
  action: z.string().max(60).optional().catch(undefined),
  patient: z.uuid().optional().catch(undefined),
  from: z.string().refine(isDay).optional().catch(undefined),
  to: z.string().refine(isDay).optional().catch(undefined),
  /** Keyset cursor: rows are never inserted in the past, so pages stay stable. */
  before: z.coerce.number().int().positive().optional().catch(undefined),
});
export type AuditFilters = z.infer<typeof auditFilters>;
export const AUDIT_PAGE = 50;

export async function listAudit(ctx: Ctx, filters: AuditFilters) {
  authorize(ctx, "audit:read");
  const range = rangeOf(filters.from ?? "2000-01-01", filters.to ?? "2100-01-01", ctx.clinic.timezone);
  const rows = await ctx.db
    .select({
      entry: t.auditLog,
      actor: t.users.name,
      token: t.apiTokens.name,
      patient: { firstName: t.patients.firstName, lastName: t.patients.lastName },
    })
    .from(t.auditLog)
    .leftJoin(t.users, eq(t.users.id, t.auditLog.actorId))
    .leftJoin(t.apiTokens, eq(t.apiTokens.id, t.auditLog.tokenId))
    .leftJoin(t.patients, eq(t.patients.id, t.auditLog.patientId))
    .where(
      and(
        eq(t.auditLog.clinicId, ctx.clinic.id),
        filters.actor ? eq(t.auditLog.actorId, filters.actor) : undefined,
        filters.action ? eq(t.auditLog.action, filters.action) : undefined,
        filters.patient ? eq(t.auditLog.patientId, filters.patient) : undefined,
        sql`${t.auditLog.at} >= ${range.start} and ${t.auditLog.at} < ${range.end}`,
        filters.before ? lt(t.auditLog.seq, filters.before) : undefined,
      ),
    )
    .orderBy(desc(t.auditLog.seq))
    .limit(AUDIT_PAGE + 1);
  return { rows: rows.slice(0, AUDIT_PAGE), hasMore: rows.length > AUDIT_PAGE };
}

export async function auditActions(ctx: Ctx): Promise<string[]> {
  authorize(ctx, "audit:read");
  const rows = await ctx.db
    .selectDistinct({ action: t.auditLog.action })
    .from(t.auditLog)
    .where(eq(t.auditLog.clinicId, ctx.clinic.id))
    .orderBy(t.auditLog.action);
  return rows.map((row) => row.action);
}

/** Every access to one patient's record, grouped by person: the answer to "who has seen my file?". */
export async function patientAccessReport(ctx: Ctx, patientId: string) {
  authorize(ctx, "audit:read");
  const { rows } = await ctx.db.execute<{
    actor: string | null;
    actorType: string;
    roles: string[] | null;
    reads: string;
    writes: string;
    firstAt: string;
    lastAt: string;
  }>(sql`
    select u.name as actor, a.actor_type as "actorType",
      (select array_agg(r.role order by r.role) from user_roles r where r.user_id = a.actor_id) as roles,
      count(*) filter (where a.action in ('patient.viewed', 'clinical_notes.read', 'patient.exported', 'quote.printed', 'mcp.tool_called')) as reads,
      count(*) filter (where a.action not in ('patient.viewed', 'clinical_notes.read', 'patient.exported', 'quote.printed', 'mcp.tool_called')) as writes,
      min(a.at) as "firstAt", max(a.at) as "lastAt"
    from audit_log a left join users u on u.id = a.actor_id
    where a.clinic_id = ${ctx.clinic.id} and a.patient_id = ${v.uuid.parse(patientId)}
    group by a.actor_id, u.name, a.actor_type order by max(a.at) desc`);
  return rows;
}

export async function checkAuditChain(ctx: Ctx) {
  authorize(ctx, "audit:read");
  return verifyAuditChain(ctx.db, ctx.clinic.id);
}

/** A patient's data, for the right of access. Includes clinical notes only when the exporter may read them. */
export async function exportPatient(ctx: Ctx, patientId: string) {
  authorize(ctx, "patients:export");
  const patient = await findPatient(ctx, patientId);
  const own = { clinicId: ctx.clinic.id, patientId };
  const [consents, contacts, appointments, plans, payments, recalls, notes] = await Promise.all([
    ctx.db
      .select()
      .from(t.patientConsents)
      .where(and(eq(t.patientConsents.clinicId, own.clinicId), eq(t.patientConsents.patientId, patientId))),
    ctx.db
      .select()
      .from(t.contactAttempts)
      .where(and(eq(t.contactAttempts.clinicId, own.clinicId), eq(t.contactAttempts.patientId, patientId))),
    ctx.db
      .select()
      .from(t.appointments)
      .where(and(eq(t.appointments.clinicId, own.clinicId), eq(t.appointments.patientId, patientId))),
    ctx.db
      .select()
      .from(t.treatmentPlans)
      .where(and(eq(t.treatmentPlans.clinicId, own.clinicId), eq(t.treatmentPlans.patientId, patientId))),
    ctx.db
      .select()
      .from(t.payments)
      .where(and(eq(t.payments.clinicId, own.clinicId), eq(t.payments.patientId, patientId))),
    ctx.db
      .select()
      .from(t.recallSchedules)
      .where(and(eq(t.recallSchedules.clinicId, own.clinicId), eq(t.recallSchedules.patientId, patientId))),
    ctx.db
      .select()
      .from(t.notes)
      .where(and(eq(t.notes.clinicId, own.clinicId), eq(t.notes.patientId, patientId))),
  ]);
  const versions = plans.length
    ? await ctx.db
        .select()
        .from(t.planVersions)
        .where(
          inArray(
            t.planVersions.planId,
            plans.map((plan) => plan.id),
          ),
        )
    : [];
  const loaded = await Promise.all(versions.map((version) => loadVersion(ctx, version)));
  const clinicalAllowed = can(ctx, "notes:clinical:read");
  const { nationalIdHash: _hash, phoneNormalized: _phone, ...person } = patient;
  await auditRead(ctx, {
    action: "patient.exported",
    entity: "patient",
    entityId: patientId,
    patientId,
    changes: { clinicalNotes: clinicalAllowed },
  });
  return {
    format: "dentalia-patient-export/1",
    exportedAt: ctx.now().toISOString(),
    clinic: { name: ctx.clinic.name, taxId: ctx.clinic.taxId },
    patient: { ...person, fullName: fullName(patient) },
    consents,
    contacts,
    appointments,
    treatmentPlans: plans.map((plan) => ({
      ...plan,
      versions: loaded.filter((version) => version.planId === plan.id),
    })),
    payments,
    recalls,
    commercialNotes: notes.filter((note) => note.kind === "commercial"),
    clinicalNotes: clinicalAllowed
      ? notes.filter((note) => note.kind === "clinical" && !note.isSubjective)
      : [],
    /** What was left out and why, so the export never looks complete when it is not. */
    omitted: {
      clinicalNotes: clinicalAllowed ? 0 : notes.filter((note) => note.kind === "clinical").length,
      subjectiveAnnotations: notes.filter((note) => note.isSubjective).length,
    },
  };
}

const CLINIC_TABLES = {
  chairs: t.chairs,
  insurers: t.insurers,
  procedures: t.procedures,
  priceLists: t.priceLists,
  priceListItems: t.priceListItems,
  patients: t.patients,
  patientConsents: t.patientConsents,
  leads: t.leads,
  contactAttempts: t.contactAttempts,
  treatmentPlans: t.treatmentPlans,
  planVersions: t.planVersions,
  planAlternatives: t.planAlternatives,
  planPhases: t.planPhases,
  planLines: t.planLines,
  planAcceptances: t.planAcceptances,
  paymentScheduleItems: t.paymentScheduleItems,
  payments: t.payments,
  financingContracts: t.financingContracts,
  appointments: t.appointments,
  tasks: t.tasks,
  recallSchedules: t.recallSchedules,
  activities: t.activities,
  marketingSpend: t.marketingSpend,
} as const;

/** The whole clinic in an open format, so nobody is locked in. Never includes passwords, sessions or tokens. */
export async function exportClinic(ctx: Ctx) {
  authorize(ctx, "clinic:export");
  const data: Record<string, unknown[]> = {};
  for (const [name, table] of Object.entries(CLINIC_TABLES)) {
    data[name] = await ctx.db.select().from(table).where(eq(table.clinicId, ctx.clinic.id));
  }
  const kinds = can(ctx, "notes:clinical:read")
    ? (["commercial", "clinical"] as const)
    : (["commercial"] as const);
  data.notes = await ctx.db
    .select()
    .from(t.notes)
    .where(and(eq(t.notes.clinicId, ctx.clinic.id), inArray(t.notes.kind, kinds)));
  data.staff = await ctx.db
    .select({
      id: t.users.id,
      name: t.users.name,
      email: t.users.email,
      licenceNumber: t.users.licenceNumber,
      isActive: t.users.isActive,
    })
    .from(t.users)
    .where(eq(t.users.clinicId, ctx.clinic.id));
  await auditRead(ctx, {
    action: "clinic.exported",
    entity: "clinic",
    entityId: ctx.clinic.id,
    changes: { clinicalNotes: kinds.length === 2 },
  });
  return {
    format: "dentalia-clinic-export/1",
    exportedAt: ctx.now().toISOString(),
    clinicalNotesIncluded: kinds.length === 2,
    clinic: ctx.clinic,
    ...data,
  };
}
