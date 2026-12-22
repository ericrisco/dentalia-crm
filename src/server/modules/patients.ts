import { and, asc, count, desc, eq, ilike, ne, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { normalizePhone } from "@/lib/contact";
import {
  CHANNELS,
  CONSENT_KINDS,
  type ConsentKind,
  LEAD_SOURCES,
  LOCALES,
  PATIENT_STATUSES,
} from "@/lib/domain";
import { diff } from "@/server/audit";
import { auditRead, authorize, type Ctx, write, type WriteCtx } from "@/server/context";
import { keyedHash } from "@/server/crypto";
import { t } from "@/server/db";
import { AppError, pgError } from "@/server/errors";
import * as v from "@/server/validation";
import { isScoped, ownPatient } from "./scope";

export const patientInput = z.object({
  firstName: v.text(80),
  lastName: v.text(120),
  birthDate: v.optionalDay.default(null),
  email: v.optionalEmail.default(null),
  phone: v.optionalPhone.default(null),
  address: v.optionalText().default(null),
  city: v.optionalText(80).default(null),
  postalCode: v.optionalText(12).default(null),
  /** Used once to compute a keyed hash; the number itself is not stored. */
  nationalId: v.optionalText(20).default(null),
  preferredChannel: z.enum(CHANNELS).default("phone"),
  preferredLocale: z.enum(LOCALES).default("es-ES"),
  source: z.enum(LEAD_SOURCES).default("other"),
  campaign: v.optionalText(120).default(null),
  referrerPatientId: v.optionalUuid.default(null),
  guarantorPatientId: v.optionalUuid.default(null),
  insurerId: v.optionalUuid.default(null),
  policyNumber: v.optionalText(40).default(null),
  coverageValidTo: v.optionalDay.default(null),
  safetyAlert: v.optionalText(120).default(null),
  tags: z
    .preprocess(
      (x) => (typeof x === "string" ? x.split(",") : x),
      z.array(z.string().trim().toLowerCase().max(30, "too_long")).max(12, "too_long"),
    )
    .transform((tags) => [...new Set(tags.filter(Boolean))])
    .default([]),
  pmsSystem: v.optionalText(40).default(null),
  pmsPatientId: v.optionalText(60).default(null),
  confirmDuplicate: v.checkbox.default(false),
});
export type PatientInput = z.input<typeof patientInput>;

export const patientFilters = z.object({
  q: z.string().trim().max(100).catch(""),
  status: z.enum(PATIENT_STATUSES).optional().catch(undefined),
  source: z.enum(LEAD_SOURCES).optional().catch(undefined),
  tag: z.string().max(30).optional().catch(undefined),
  page: v.page,
});
export type PatientFilters = z.infer<typeof patientFilters>;

const hashId = (id: string) => keyedHash("national-id", id.replace(/[\s.-]/g, "").toUpperCase());
const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

function searchCondition(q: string): SQL | undefined {
  if (!q) return undefined;
  const phone = q.replace(/\D/g, "");
  return or(
    ilike(sql`unaccent(${t.patients.firstName} || ' ' || ${t.patients.lastName})`, sql`unaccent(${like(q)})`),
    ilike(t.patients.email, like(q)),
    phone.length >= 4 ? ilike(t.patients.phoneNormalized, like(phone)) : undefined,
  );
}

const inClinic = (ctx: Ctx) => and(eq(t.patients.clinicId, ctx.clinic.id), ownPatient(ctx, t.patients.id));

export async function listPatients(ctx: Ctx, filters: PatientFilters) {
  authorize(ctx, "patients:read");
  const where = and(
    inClinic(ctx),
    searchCondition(filters.q),
    filters.status ? eq(t.patients.status, filters.status) : ne(t.patients.status, "archived"),
    filters.source ? eq(t.patients.source, filters.source) : undefined,
    filters.tag ? sql`${filters.tag} = any(${t.patients.tags})` : undefined,
  );
  const [rows, [total]] = await Promise.all([
    ctx.db
      .select({
        id: t.patients.id,
        firstName: t.patients.firstName,
        lastName: t.patients.lastName,
        phone: t.patients.phone,
        email: t.patients.email,
        source: t.patients.source,
        status: t.patients.status,
        tags: t.patients.tags,
        noShowCount: t.patients.noShowCount,
        // Drizzle leaves columns unqualified when it selects from one table, so the subqueries name it.
        lastVisitAt:
          sql<Date | null>`(select max(a.starts_at) from appointments a where a.patient_id = ${t.patients}.id and a.status = 'attended')`.mapWith(
            t.appointments.startsAt,
          ),
        openPlanCents:
          sql<number>`coalesce((select sum(p.total_cents) from treatment_plans p where p.patient_id = ${t.patients}.id and p.stage in ('presented', 'negotiation') and ${isScoped(ctx) ? sql`p.dentist_id = ${ctx.actor.userId}` : sql`true`}), 0)`.mapWith(
            Number,
          ),
      })
      .from(t.patients)
      .where(where)
      .orderBy(asc(t.patients.lastName), asc(t.patients.firstName), asc(t.patients.id))
      .limit(v.PAGE_SIZE)
      .offset((filters.page - 1) * v.PAGE_SIZE),
    ctx.db.select({ n: count() }).from(t.patients).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

/** Quick search for pickers. */
export async function searchPatients(ctx: Ctx, q: string, limit = 8) {
  authorize(ctx, "patients:read");
  if (q.trim().length < 2) return [];
  return ctx.db
    .select({
      id: t.patients.id,
      firstName: t.patients.firstName,
      lastName: t.patients.lastName,
      phone: t.patients.phone,
      birthDate: t.patients.birthDate,
    })
    .from(t.patients)
    .where(and(inClinic(ctx), searchCondition(q.trim()), ne(t.patients.status, "archived")))
    .orderBy(asc(t.patients.lastName))
    .limit(limit);
}

export async function patientTags(ctx: Ctx): Promise<string[]> {
  authorize(ctx, "patients:read");
  const { rows } = await ctx.db.execute<{ tag: string }>(
    sql`select distinct unnest(${t.patients.tags}) as tag from ${t.patients} where ${inClinic(ctx)} order by 1`,
  );
  return rows.map((row) => row.tag);
}

/** The row, or `not_found` — also when it belongs to another clinic or to someone else's patient list. */
export async function findPatient(ctx: Ctx, id: string) {
  const [row] = z.uuid().safeParse(id).success
    ? await ctx.db
        .select()
        .from(t.patients)
        .where(and(eq(t.patients.id, id), inClinic(ctx)))
    : [];
  if (!row) throw new AppError("not_found");
  return row;
}

/** Full record for the patient screen. Opening it is an audited access. */
export async function openPatient(ctx: Ctx, id: string) {
  authorize(ctx, "patients:read");
  const patient = await findPatient(ctx, id);
  const related = async (relatedId: string | null) =>
    relatedId
      ? ((
          await ctx.db
            .select({ id: t.patients.id, firstName: t.patients.firstName, lastName: t.patients.lastName })
            .from(t.patients)
            .where(and(eq(t.patients.id, relatedId), inClinic(ctx)))
        )[0] ?? null)
      : null;
  const [referrer, guarantor, insurer] = await Promise.all([
    related(patient.referrerPatientId),
    related(patient.guarantorPatientId),
    patient.insurerId
      ? ctx.db
          .select()
          .from(t.insurers)
          .where(and(eq(t.insurers.id, patient.insurerId), eq(t.insurers.clinicId, ctx.clinic.id)))
          .then((r) => r[0] ?? null)
      : null,
  ]);
  await auditRead(ctx, { action: "patient.viewed", entity: "patient", entityId: id, patientId: id });
  return { ...patient, referrer, guarantor, insurer };
}

export async function findDuplicates(
  ctx: Ctx,
  input: { phone: string | null; email: string | null; nationalId?: string | null },
  excludeId?: string,
) {
  authorize(ctx, "patients:read");
  const phone = normalizePhone(input.phone);
  const conditions = [
    phone ? eq(t.patients.phoneNormalized, phone) : undefined,
    input.email ? eq(sql`lower(${t.patients.email})`, input.email.toLowerCase()) : undefined,
    input.nationalId ? eq(t.patients.nationalIdHash, hashId(input.nationalId)) : undefined,
  ].filter((c) => c !== undefined);
  if (conditions.length === 0) return [];
  return ctx.db
    .select({ id: t.patients.id, firstName: t.patients.firstName, lastName: t.patients.lastName })
    .from(t.patients)
    .where(and(inClinic(ctx), or(...conditions), excludeId ? ne(t.patients.id, excludeId) : undefined))
    .limit(5);
}

function toRow(data: z.output<typeof patientInput>) {
  const { nationalId, confirmDuplicate: _confirm, ...rest } = data;
  return {
    ...rest,
    phoneNormalized: normalizePhone(rest.phone),
    ...(nationalId ? { nationalIdHash: hashId(nationalId) } : {}),
  };
}

async function checkReferences(ctx: Ctx, data: z.output<typeof patientInput>, selfId?: string) {
  for (const field of ["referrerPatientId", "guarantorPatientId"] as const) {
    const id = data[field];
    if (id === null) continue;
    if (id === selfId) throw new AppError("invalid", {}, field);
    await findPatient(ctx, id);
  }
}

async function refuseDuplicates(ctx: Ctx, data: z.output<typeof patientInput>, selfId?: string) {
  if (data.confirmDuplicate) return;
  const [match] = await findDuplicates(ctx, data, selfId);
  if (match)
    throw new AppError("duplicate_patient", { name: `${match.firstName} ${match.lastName}`, id: match.id });
}

export async function createPatient(ctx: Ctx | WriteCtx, input: PatientInput) {
  authorize(ctx, "patients:write");
  const data = patientInput.parse(input);
  return write(ctx, async (w) => {
    await refuseDuplicates(w, data);
    await checkReferences(w, data);
    const [patient] = await refusingTakenNumber(() =>
      w.db
        .insert(t.patients)
        .values({ ...toRow(data), clinicId: w.clinic.id, createdBy: w.actor.userId })
        .returning(),
    );
    if (!patient) throw new AppError("conflict");
    w.audit({
      action: "patient.created",
      entity: "patient",
      entityId: patient.id,
      patientId: patient.id,
      changes: { source: patient.source },
    });
    w.activity({ type: "patient.created", patientId: patient.id });
    return patient;
  });
}

/** The access log cannot be erased, so it says that these changed and never to what. */
const PERSONAL = [
  ...["firstName", "lastName", "birthDate", "nationalIdHash", "phone", "phoneNormalized", "email", "address"],
  ...["city", "postalCode", "policyNumber", "safetyAlert", "tags", "pmsPatientId"],
];

/** The same number of the clinic's other program cannot belong to two patients. */
async function refusingTakenNumber<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (pgError(error)?.constraint === "patients_pms_uq")
      throw new AppError("record_number_taken", {}, "pmsPatientId");
    throw error;
  }
}

export async function updatePatient(ctx: Ctx, id: string, input: PatientInput) {
  authorize(ctx, "patients:write");
  const data = patientInput.parse(input);
  return write(ctx, async (w) => {
    const before = await findPatient(w, id);
    await refuseDuplicates(w, data, id);
    await checkReferences(w, data, id);
    const row = toRow(data);
    await refusingTakenNumber(() =>
      w.db
        .update(t.patients)
        .set(row)
        .where(and(eq(t.patients.id, id), eq(t.patients.clinicId, w.clinic.id))),
    );
    const changes = diff<Record<string, unknown>>(before, row, PERSONAL);
    w.audit({ action: "patient.updated", entity: "patient", entityId: id, patientId: id, changes });
  });
}

export async function setPatientStatus(ctx: Ctx, id: string, status: unknown) {
  authorize(ctx, "patients:write");
  const next = z.enum(PATIENT_STATUSES).parse(status);
  return write(ctx, async (w) => {
    const before = await findPatient(w, id);
    if (before.status === next) return;
    await w.db
      .update(t.patients)
      .set({ status: next })
      .where(and(eq(t.patients.id, id), eq(t.patients.clinicId, w.clinic.id)));
    w.audit({
      action: "patient.status_changed",
      entity: "patient",
      entityId: id,
      patientId: id,
      changes: { status: { from: before.status, to: next } },
    });
    w.activity({ type: "patient.status_changed", patientId: id, payload: { from: before.status, to: next } });
  });
}

export const consentInput = z.object({
  kind: z.enum(CONSENT_KINDS),
  granted: v.checkbox,
  wording: v.text(600),
  channel: z.enum(CHANNELS),
});

export async function recordConsent(ctx: Ctx, patientId: string, input: z.input<typeof consentInput>) {
  authorize(ctx, "consents:write");
  const data = consentInput.parse(input);
  return write(ctx, async (w) => {
    await findPatient(w, patientId);
    await w.db
      .insert(t.patientConsents)
      .values({ ...data, clinicId: w.clinic.id, patientId, recordedBy: w.actor.userId, recordedAt: w.now() });
    const type = data.granted ? "consent.granted" : "consent.withdrawn";
    w.audit({
      action: type,
      entity: "consent",
      entityId: patientId,
      patientId,
      changes: { kind: data.kind, channel: data.channel },
    });
    w.activity({ type, patientId, payload: { kind: data.kind } });
  });
}

export async function patientConsents(ctx: Ctx, patientId: string) {
  authorize(ctx, "patients:read");
  await findPatient(ctx, patientId);
  const history = await ctx.db
    .select({ consent: t.patientConsents, recordedBy: t.users.name })
    .from(t.patientConsents)
    .leftJoin(t.users, eq(t.users.id, t.patientConsents.recordedBy))
    .where(and(eq(t.patientConsents.clinicId, ctx.clinic.id), eq(t.patientConsents.patientId, patientId)))
    .orderBy(desc(t.patientConsents.recordedAt), desc(t.patientConsents.id));
  // No row means no consent: absence is never read as permission.
  const current = Object.fromEntries(
    CONSENT_KINDS.map((kind) => [
      kind,
      history.find((h) => h.consent.kind === kind)?.consent.granted ?? false,
    ]),
  );
  return { history, current: current as Record<ConsentKind, boolean> };
}
