import { and, asc, eq, gte, lt, ne, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { CHANNELS, RECALL_TYPES } from "@/lib/domain";
import { addMonths, startOfMonth, today } from "@/lib/time";
import { authorize, type Ctx, write } from "@/server/context";
import { t } from "@/server/db";
import { AppError } from "@/server/errors";
import * as v from "@/server/validation";
import { findPatient } from "./patients";
import { ownPatient } from "./scope";

export const recallFilters = z.object({
  view: z.enum(["overdue", "month", "lapsed"]).catch("month"),
  /** `YYYY-MM`. Defaults to the current month. */
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional()
    .catch(undefined),
  type: z.enum(RECALL_TYPES).optional().catch(undefined),
});
export type RecallFilters = z.infer<typeof recallFilters>;

const nextVisit = (ctx: Ctx) =>
  sql<Date | null>`(select min(a.starts_at) from appointments a where a.patient_id = ${t.patients.id} and a.status in ('booked', 'confirmed') and a.starts_at > ${ctx.now()})`.mapWith(
    t.appointments.startsAt,
  );
const lastVisit =
  sql<Date | null>`(select max(a.starts_at) from appointments a where a.patient_id = ${t.patients.id} and a.status = 'attended')`.mapWith(
    t.appointments.startsAt,
  );

/** Patients due for a check-up, by month or overdue, with the visit they already have booked, if any. */
export async function listRecall(ctx: Ctx, filters: RecallFilters, limit = 200) {
  authorize(ctx, "recall:read");
  const day = today(ctx.clinic.timezone, ctx.now());
  const month = `${filters.month ?? day.slice(0, 7)}-01`;
  const period: SQL | undefined =
    filters.view === "overdue"
      ? lt(t.recallSchedules.dueOn, day)
      : and(gte(t.recallSchedules.dueOn, month), lt(t.recallSchedules.dueOn, addMonths(month, 1)));
  return ctx.db
    .select({
      recall: t.recallSchedules,
      patient: {
        id: t.patients.id,
        firstName: t.patients.firstName,
        lastName: t.patients.lastName,
        phone: t.patients.phone,
        email: t.patients.email,
        preferredChannel: t.patients.preferredChannel,
      },
      nextVisitAt: nextVisit(ctx),
    })
    .from(t.recallSchedules)
    .innerJoin(t.patients, eq(t.patients.id, t.recallSchedules.patientId))
    .where(
      and(
        eq(t.recallSchedules.clinicId, ctx.clinic.id),
        eq(t.recallSchedules.isActive, true),
        ne(t.patients.status, "archived"),
        ownPatient(ctx, t.patients.id),
        period,
        filters.type ? eq(t.recallSchedules.type, filters.type) : undefined,
      ),
    )
    .orderBy(asc(t.recallSchedules.dueOn), asc(t.patients.lastName))
    .limit(limit);
}

/** Patients with no visit in more than a year and nothing booked. */
export async function listLapsed(ctx: Ctx, limit = 200) {
  authorize(ctx, "recall:read");
  const cutoff = addMonths(today(ctx.clinic.timezone, ctx.now()), -12);
  return ctx.db
    .select({
      patient: {
        id: t.patients.id,
        firstName: t.patients.firstName,
        lastName: t.patients.lastName,
        phone: t.patients.phone,
        email: t.patients.email,
        preferredChannel: t.patients.preferredChannel,
      },
      lastVisitAt: lastVisit,
    })
    .from(t.patients)
    .where(
      and(
        eq(t.patients.clinicId, ctx.clinic.id),
        ne(t.patients.status, "archived"),
        ownPatient(ctx, t.patients.id),
        sql`${lastVisit} < ${cutoff}::date`,
        sql`${nextVisit(ctx)} is null`,
      ),
    )
    .orderBy(asc(lastVisit))
    .limit(limit);
}

export async function recallCounts(ctx: Ctx) {
  authorize(ctx, "recall:read");
  const day = today(ctx.clinic.timezone, ctx.now());
  const [row] = await ctx.db
    .select({
      overdue: sql<number>`count(*) filter (where ${t.recallSchedules.dueOn} < ${day})`.mapWith(Number),
      month:
        sql<number>`count(*) filter (where ${gte(t.recallSchedules.dueOn, startOfMonth(day))} and ${lt(t.recallSchedules.dueOn, addMonths(startOfMonth(day), 1))})`.mapWith(
          Number,
        ),
    })
    .from(t.recallSchedules)
    .innerJoin(t.patients, eq(t.patients.id, t.recallSchedules.patientId))
    .where(
      and(
        eq(t.recallSchedules.clinicId, ctx.clinic.id),
        eq(t.recallSchedules.isActive, true),
        ne(t.patients.status, "archived"),
        ownPatient(ctx, t.patients.id),
      ),
    );
  return row ?? { overdue: 0, month: 0 };
}

export async function patientRecall(ctx: Ctx, patientId: string) {
  authorize(ctx, "patients:read");
  await findPatient(ctx, patientId);
  return ctx.db
    .select()
    .from(t.recallSchedules)
    .where(and(eq(t.recallSchedules.patientId, patientId), eq(t.recallSchedules.clinicId, ctx.clinic.id)))
    .orderBy(asc(t.recallSchedules.dueOn));
}

const scheduleInput = z.object({
  type: z.enum(RECALL_TYPES, "required"),
  intervalMonths: v.integer(1, 60),
  dueOn: v.day,
  isActive: v.checkbox.default(true),
});

export async function saveRecall(ctx: Ctx, patientId: string, input: z.input<typeof scheduleInput>) {
  authorize(ctx, "recall:write");
  const data = scheduleInput.parse(input);
  return write(ctx, async (w) => {
    await findPatient(w, patientId);
    const [row] = await w.db
      .insert(t.recallSchedules)
      .values({ ...data, clinicId: w.clinic.id, patientId })
      .onConflictDoUpdate({
        target: [t.recallSchedules.patientId, t.recallSchedules.type],
        set: { intervalMonths: data.intervalMonths, dueOn: data.dueOn, isActive: data.isActive },
      })
      .returning();
    w.audit({ action: "recall.saved", entity: "recall", entityId: row?.id, patientId, changes: data });
  });
}

/** Records that the patient was reminded. Sending messages is outside v1. */
export async function logRecallContact(ctx: Ctx, recallId: string, channel: unknown) {
  authorize(ctx, "recall:write");
  const used = z.enum(CHANNELS).parse(channel);
  return write(ctx, async (w) => {
    const [row] = await w.db
      .select()
      .from(t.recallSchedules)
      .where(
        and(eq(t.recallSchedules.id, v.uuid.parse(recallId)), eq(t.recallSchedules.clinicId, w.clinic.id)),
      );
    if (!row) throw new AppError("not_found");
    await findPatient(w, row.patientId);
    await w.db
      .update(t.recallSchedules)
      .set({ lastContactAt: w.now() })
      .where(eq(t.recallSchedules.id, row.id));
    w.audit({
      action: "recall.contacted",
      entity: "recall",
      entityId: row.id,
      patientId: row.patientId,
      changes: { channel: used },
    });
    w.activity({
      type: "recall.contacted",
      patientId: row.patientId,
      payload: { type: row.type, channel: used },
    });
  });
}
