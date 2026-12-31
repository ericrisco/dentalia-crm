import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  APPOINTMENT_STATUSES,
  APPOINTMENT_TYPES,
  type AppointmentStatus,
  CANCEL_REASONS,
  DAY_PARTS,
  FIRST_VISIT_TYPES,
} from "@/lib/domain";
import {
  addDays,
  addMonths,
  dayOf,
  dayRange,
  daysBetween,
  minutesOf,
  rangeOf,
  today,
  wallClockToInstant,
} from "@/lib/time";
import { loadMessages } from "@/i18n/messages";
import { authorize, can, type Ctx, write, type WriteCtx } from "@/server/context";
import { t } from "@/server/db";
import { AppError, pgError } from "@/server/errors";
import { canOwnPlans, canTreat } from "@/server/permissions";
import * as v from "@/server/validation";
import { rolesOf } from "../auth/sessions";
import { cancelCadence, startCadence } from "./cadences";
import { findProcedure } from "./catalogue";
import { findLead, setLeadStage } from "./leads";
import { findPatient } from "./patients";
import { findPlan, startTreatment } from "./plans";
import { hideMoney, ownAppointment, ownPlan } from "./scope";

type Appointment = typeof t.appointments.$inferSelect;
export const LIVE_STATUSES: AppointmentStatus[] = ["booked", "confirmed", "attended"];

const professional = { id: t.users.id, name: t.users.name };

function appointmentQuery(ctx: Ctx) {
  return ctx.db
    .select({
      appointment: t.appointments,
      professional,
      chair: { id: t.chairs.id, name: t.chairs.name },
      patient: {
        id: t.patients.id,
        firstName: t.patients.firstName,
        lastName: t.patients.lastName,
        phone: t.patients.phone,
        preferredChannel: t.patients.preferredChannel,
        noShowCount: t.patients.noShowCount,
        safetyAlert: t.patients.safetyAlert,
      },
      lead: { id: t.leads.id, name: t.leads.name, phone: t.leads.phone },
      procedure: { code: t.procedures.code, nameEn: t.procedures.nameEn, nameEs: t.procedures.nameEs },
    })
    .from(t.appointments)
    .innerJoin(t.users, eq(t.users.id, t.appointments.professionalId))
    .innerJoin(t.chairs, eq(t.chairs.id, t.appointments.chairId))
    .leftJoin(t.patients, eq(t.patients.id, t.appointments.patientId))
    .leftJoin(t.leads, eq(t.leads.id, t.appointments.leadId))
    .leftJoin(t.procedures, eq(t.procedures.id, t.appointments.procedureId));
}
export type AgendaItem = Awaited<ReturnType<typeof listAppointments>>[number];

/** Appointments of the clinic days `from`..`to`, both included. */
export async function listAppointments(
  ctx: Ctx,
  range: { from: string; to: string; professionalId?: string; chairId?: string; live?: boolean },
) {
  authorize(ctx, "agenda:read");
  const { start, end } = rangeOf(range.from, range.to, ctx.clinic.timezone);
  return appointmentQuery(ctx)
    .where(
      and(
        eq(t.appointments.clinicId, ctx.clinic.id),
        ownAppointment(ctx),
        lt(t.appointments.startsAt, end),
        gt(t.appointments.endsAt, start),
        range.professionalId ? eq(t.appointments.professionalId, range.professionalId) : undefined,
        range.chairId ? eq(t.appointments.chairId, range.chairId) : undefined,
        range.live ? inArray(t.appointments.status, LIVE_STATUSES) : undefined,
      ),
    )
    .orderBy(asc(t.appointments.startsAt));
}

/** Visits of one clinic day still waiting for the patient's confirmation: reception phones them the day before. */
export async function visitsToConfirm(ctx: Ctx, day: string) {
  const visits = await listAppointments(ctx, { from: day, to: day });
  return visits.filter(
    (item) =>
      item.appointment.status === "booked" && dayOf(item.appointment.startsAt, ctx.clinic.timezone) === day,
  );
}

export async function patientAppointments(ctx: Ctx, patientId: string) {
  authorize(ctx, "agenda:read");
  await findPatient(ctx, patientId);
  return appointmentQuery(ctx)
    .where(
      and(
        eq(t.appointments.clinicId, ctx.clinic.id),
        ownAppointment(ctx),
        eq(t.appointments.patientId, patientId),
      ),
    )
    .orderBy(sql`${t.appointments.startsAt} desc`);
}

export async function getAppointment(ctx: Ctx, id: string) {
  authorize(ctx, "agenda:read");
  const [row] = z.uuid().safeParse(id).success
    ? await appointmentQuery(ctx).where(
        and(eq(t.appointments.id, id), eq(t.appointments.clinicId, ctx.clinic.id), ownAppointment(ctx)),
      )
    : [];
  if (!row) throw new AppError("not_found");
  return row;
}

export async function listChairs(ctx: Ctx, activeOnly = true) {
  return ctx.db
    .select()
    .from(t.chairs)
    .where(and(eq(t.chairs.clinicId, ctx.clinic.id), activeOnly ? eq(t.chairs.isActive, true) : undefined))
    .orderBy(asc(t.chairs.position), asc(t.chairs.name));
}

/**
 * The active rooms or professionals, then those switched off that still hold one of `items`, so no visit is left
 * without a column.
 */
export function withVisitHolders<R extends { id: string; name: string }>(
  active: R[],
  items: AgendaItem[],
  pick: (item: AgendaItem) => { id: string; name: string },
): ((R | { id: string; name: string }) & { inactive: boolean })[] {
  const result: ((R | { id: string; name: string }) & { inactive: boolean })[] = active.map((resource) => ({
    ...resource,
    inactive: false,
  }));
  for (const item of items) {
    const { id, name } = pick(item);
    if (!result.some((resource) => resource.id === id)) result.push({ id, name, inactive: true });
  }
  return result;
}

/** Active staff who may hold appointments, with their roles. */
export async function listProfessionals(ctx: Ctx) {
  const { rows } = await ctx.db.execute<{ id: string; name: string; roles: string[] }>(sql`
    select u.id, u.name, array_agg(r.role order by r.role) as roles
    from users u join user_roles r on r.user_id = u.id
    where u.clinic_id = ${ctx.clinic.id} and u.is_active
    group by u.id, u.name
    having array_agg(r.role) && array['dentist', 'hygienist', 'external_dentist']
    order by u.name`);
  return rows;
}

export const appointmentInput = z
  .object({
    patientId: v.optionalUuid.default(null),
    leadId: v.optionalUuid.default(null),
    planId: v.optionalUuid.default(null),
    chairId: v.uuid,
    professionalId: v.uuid,
    procedureId: v.optionalUuid.default(null),
    type: z.enum(APPOINTMENT_TYPES, "required"),
    day: v.day,
    time: v.clock,
    durationMinutes: v.integer(5, 480),
    note: v.optionalText(300).default(null),
  })
  .refine((a) => a.patientId !== null || a.leadId !== null, {
    error: "patient_or_lead",
    path: ["patientId"],
  });
export type AppointmentInput = z.input<typeof appointmentInput>;

/** Checks everything about a slot except overlaps, which the database refuses by itself. */
async function checkSlot(ctx: Ctx, data: z.output<typeof appointmentInput>) {
  const { timezone, opensAt, closesAt } = ctx.clinic;
  const startsAt = wallClockToInstant(data.day, data.time, timezone);
  if (!startsAt) throw new AppError("time_does_not_exist", {}, "time");
  if (data.day < today(timezone, ctx.now())) throw new AppError("in_the_past", {}, "day");
  const start = minutesOf(data.time);
  if (start < minutesOf(opensAt) || start + data.durationMinutes > minutesOf(closesAt))
    throw new AppError("outside_hours", { opensAt, closesAt }, "time");
  const [chair] = await ctx.db
    .select()
    .from(t.chairs)
    .where(
      and(eq(t.chairs.id, data.chairId), eq(t.chairs.clinicId, ctx.clinic.id), eq(t.chairs.isActive, true)),
    );
  if (!chair) throw new AppError("not_found", {}, "chairId");
  const [user] = await ctx.db
    .select()
    .from(t.users)
    .where(
      and(
        eq(t.users.id, data.professionalId),
        eq(t.users.clinicId, ctx.clinic.id),
        eq(t.users.isActive, true),
      ),
    );
  if (!user) throw new AppError("not_found", {}, "professionalId");
  const roles = await rolesOf(ctx.db, user.id);
  if (!canTreat(roles)) throw new AppError("professional_cannot_treat", {}, "professionalId");
  const procedure = data.procedureId ? await findProcedure(ctx, data.procedureId) : null;
  // A hygienist may only take recall visits and the acts the catalogue allows them (Ley 10/1986, RD 1594/1994).
  if (!canOwnPlans(roles) && !(procedure ? procedure.hygienistAllowed : data.type === "recall"))
    throw new AppError("hygienist_not_allowed", {}, "professionalId");
  return { startsAt, endsAt: new Date(startsAt.getTime() + data.durationMinutes * 60_000) };
}

/** Turns the database's overlap refusal into a message about the chair or the professional. */
async function refusingOverlaps<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const constraint = pgError(error)?.constraint;
    if (constraint === "appointments_chair_overlap") throw new AppError("chair_taken", {}, "chairId");
    if (constraint === "appointments_professional_overlap")
      throw new AppError("professional_taken", {}, "professionalId");
    throw error;
  }
}

export async function bookAppointment(ctx: Ctx, input: AppointmentInput) {
  authorize(ctx, "agenda:write");
  const data = appointmentInput.parse(input);
  return refusingOverlaps(() =>
    write(ctx, async (w) => {
      const lead = data.leadId ? await findLead(w, data.leadId) : null;
      const patientId = data.patientId ?? lead?.patientId ?? null;
      if (patientId) await findPatient(w, patientId);
      if (data.planId && (await findPlan(w, data.planId)).patientId !== patientId)
        throw new AppError("not_found", {}, "planId");
      const slot = await checkSlot(w, data);
      const { day: _day, time: _time, durationMinutes: _duration, ...rest } = data;
      const [appointment] = await w.db
        .insert(t.appointments)
        .values({
          ...rest,
          ...slot,
          patientId,
          clinicId: w.clinic.id,
          bookedAt: w.now(),
          createdBy: w.actor.userId,
        })
        .returning();
      if (!appointment) throw new AppError("conflict");
      record(w, appointment, "appointment.booked");
      // A booked visit answers the calls that were meant to get one booked.
      if (lead) await cancelCadence(w, "lead_created", { leadId: lead.id });
      if (patientId) await cancelCadence(w, "no_show", { patientId });
      else if (lead) await cancelCadence(w, "no_show", { leadId: lead.id });
      if (patientId) await cancelRebookCalls(w, { patientId });
      else if (lead) await cancelRebookCalls(w, { leadId: lead.id });
      if (
        lead &&
        FIRST_VISIT_TYPES.includes(data.type) &&
        ["new", "contacted", "lost"].includes(lead.stage)
      ) {
        if (!lead.firstResponseAt)
          await w.db.update(t.leads).set({ firstResponseAt: w.now() }).where(eq(t.leads.id, lead.id));
        await setLeadStage(w, lead, "visit_booked");
      }
      const leadDays = daysBetween(today(w.clinic.timezone, w.now()), data.day);
      return {
        appointment,
        lateFirstVisit: FIRST_VISIT_TYPES.includes(data.type) && leadDays > w.clinic.firstVisitMaxDays,
      };
    }),
  );
}

function record(w: WriteCtx, appointment: Appointment, type: string, extra: Record<string, string> = {}) {
  const payload = { type: appointment.type, startsAt: appointment.startsAt.toISOString(), ...extra };
  w.audit({
    action: type,
    entity: "appointment",
    entityId: appointment.id,
    patientId: appointment.patientId,
    changes: payload,
  });
  w.activity({
    type,
    patientId: appointment.patientId,
    leadId: appointment.leadId,
    planId: appointment.planId,
    payload,
  });
}

async function lockAppointment(w: WriteCtx, id: string): Promise<Appointment> {
  const [row] = z.uuid().safeParse(id).success
    ? await w.db
        .select()
        .from(t.appointments)
        .where(and(eq(t.appointments.id, id), eq(t.appointments.clinicId, w.clinic.id), ownAppointment(w)))
        .for("update")
    : [];
  if (!row) throw new AppError("not_found");
  return row;
}

export async function rescheduleAppointment(
  ctx: Ctx,
  id: string,
  input: {
    chairId: string;
    professionalId: string;
    day: string;
    time: string;
    durationMinutes: number | string;
  },
) {
  authorize(ctx, "agenda:write");
  return refusingOverlaps(() =>
    write(ctx, async (w) => {
      const before = await lockAppointment(w, id);
      if (before.status !== "booked" && before.status !== "confirmed")
        throw new AppError("status_not_allowed");
      const data = appointmentInput.parse({ ...before, ...input });
      const slot = await checkSlot(w, data);
      const [after] = await w.db
        .update(t.appointments)
        .set({ ...slot, chairId: data.chairId, professionalId: data.professionalId, status: "booked" })
        .where(eq(t.appointments.id, id))
        .returning();
      record(w, after!, "appointment.rescheduled", { from: before.startsAt.toISOString() });
    }),
  );
}

const NEXT_STATUS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  booked: ["confirmed", "attended", "no_show", "cancelled", "late_cancelled"],
  confirmed: ["attended", "no_show", "cancelled", "late_cancelled"],
  // A wrong no-show can be corrected; the patient's counter goes back too.
  no_show: ["attended"],
  attended: [],
  cancelled: [],
  late_cancelled: [],
};
export const nextStatuses = (status: AppointmentStatus) => NEXT_STATUS[status];

/** `reason` says why a visit was cancelled; it may come only with a cancel, and empty means none. */
export async function setAppointmentStatus(ctx: Ctx, id: string, status: unknown, reason?: unknown) {
  authorize(ctx, "agenda:write");
  const next = z.enum(APPOINTMENT_STATUSES).parse(status);
  const cancelReason = z
    .enum(CANCEL_REASONS)
    .optional()
    .parse(reason === "" || reason === null ? undefined : reason);
  if (cancelReason && !CANCELLED.includes(next)) throw new AppError("invalid", {}, "reason");
  return refusingOverlaps(() =>
    write(ctx, async (w) => {
      const appointment = await lockAppointment(w, id);
      if (!nextStatuses(appointment.status).includes(next)) throw new AppError("status_not_allowed");
      const day = dayOf(appointment.startsAt, w.clinic.timezone);
      if ((next === "attended" || next === "no_show") && day > today(w.clinic.timezone, w.now()))
        throw new AppError("not_started_yet");
      await w.db
        .update(t.appointments)
        .set({ status: next, cancelReason: cancelReason ?? null })
        .where(eq(t.appointments.id, id));
      record(w, appointment, "appointment.status_changed", {
        from: appointment.status,
        to: next,
        ...(cancelReason ? { reason: cancelReason } : {}),
      });
      if (next === "attended") await onAttended(w, appointment, day);
      if (next === "no_show") await onNoShow(w, appointment);
      if (next === "cancelled" || next === "late_cancelled" || next === "no_show")
        await onVisitLost(w, appointment);
      const cancelled = CANCELLED.includes(next);
      return { offerCall: cancelled && (await rebookCallOffer(w, { ...appointment, status: next })) };
    }),
  );
}

const CANCELLED: AppointmentStatus[] = ["cancelled", "late_cancelled"];

/** The open or done call left to give this visit a new date. Cancelled ones do not count. */
async function rebookCallOf(ctx: Ctx, appointmentId: string) {
  const [task] = await ctx.db
    .select()
    .from(t.tasks)
    .where(
      and(
        eq(t.tasks.clinicId, ctx.clinic.id),
        eq(t.tasks.appointmentId, appointmentId),
        isNull(t.tasks.cadenceTrigger),
        ne(t.tasks.status, "cancelled"),
      ),
    )
    .limit(1);
  return task ?? null;
}

/** Another booked or confirmed visit of the same patient (or lead, when there is no patient) from today on. */
async function hasLiveVisit(ctx: Ctx, appointment: Appointment) {
  const { start } = dayRange(today(ctx.clinic.timezone, ctx.now()), ctx.clinic.timezone);
  const [live] = await ctx.db
    .select({ id: t.appointments.id })
    .from(t.appointments)
    .where(
      and(
        eq(t.appointments.clinicId, ctx.clinic.id),
        appointment.patientId
          ? eq(t.appointments.patientId, appointment.patientId)
          : eq(t.appointments.leadId, appointment.leadId!),
        ne(t.appointments.id, appointment.id),
        inArray(t.appointments.status, ["booked", "confirmed"]),
        gte(t.appointments.startsAt, start),
      ),
    )
    .limit(1);
  return Boolean(live);
}

/**
 * Whether to offer reception a call to give a cancelled visit a new date. The service and the screens share it,
 * so they never disagree.
 */
export async function rebookCallOffer(ctx: Ctx, appointment: Appointment) {
  if (!CANCELLED.includes(appointment.status)) return false;
  if (!can(ctx, "tasks:write") || !can(ctx, "agenda:write")) return false;
  if (await rebookCallOf(ctx, appointment.id)) return false;
  return !(await hasLiveVisit(ctx, appointment));
}

/** The call left to give this visit a new date, if any. */
export async function rebookCall(ctx: Ctx, appointmentId: string) {
  authorize(ctx, "tasks:read");
  return rebookCallOf(ctx, appointmentId);
}

/**
 * Leaves reception a phone call for tomorrow to give a cancelled visit a new date, and keeps on the visit the part
 * of the day that suits the person. Asking twice returns the first call and keeps the first choice: the lock on the
 * visit makes two requests wait for each other.
 */
export async function leaveRebookCall(ctx: Ctx, appointmentId: string, dayPart: unknown = "any") {
  authorize(ctx, "tasks:write");
  authorize(ctx, "agenda:write");
  const preferredDayPart = z.enum(DAY_PARTS).parse(dayPart);
  return write(ctx, async (w) => {
    const appointment = await lockAppointment(w, appointmentId);
    if (!CANCELLED.includes(appointment.status)) throw new AppError("status_not_allowed");
    const existing = await rebookCallOf(w, appointment.id);
    if (existing) return { task: existing, created: false };
    if (await hasLiveVisit(w, appointment)) throw new AppError("has_live_visit");
    // The title is in the language of the clinic, whoever leaves the call, like cadence titles.
    // Read the message directly: importing next-intl here breaks the seed, which runs
    // this module under the react-server condition (no useContext in that React build).
    const { tasks: messages } = await loadMessages(w.clinic.defaultLocale);
    const [task] = await w.db
      .insert(t.tasks)
      .values({
        clinicId: w.clinic.id,
        title: messages.rebookCallTitle,
        channel: "phone",
        dueOn: addDays(today(w.clinic.timezone, w.now()), 1),
        assigneeRole: "receptionist",
        patientId: appointment.patientId,
        leadId: appointment.leadId,
        appointmentId: appointment.id,
        createdBy: w.actor.userId,
      })
      .returning();
    if (!task) throw new AppError("conflict");
    await w.db.update(t.appointments).set({ preferredDayPart }).where(eq(t.appointments.id, appointment.id));
    w.audit({
      action: "task.created",
      entity: "task",
      entityId: task.id,
      patientId: task.patientId,
      changes: { title: task.title, dueOn: task.dueOn, dayPart: preferredDayPart },
    });
    return { task, created: true };
  });
}

/** A new visit answers the calls left to give a cancelled one a new date. Manual and cadence tasks stay. */
async function cancelRebookCalls(w: WriteCtx, subject: { patientId: string } | { leadId: string }) {
  await w.db
    .update(t.tasks)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(t.tasks.clinicId, w.clinic.id),
        "patientId" in subject
          ? eq(t.tasks.patientId, subject.patientId)
          : eq(t.tasks.leadId, subject.leadId),
        isNotNull(t.tasks.appointmentId),
        isNull(t.tasks.cadenceTrigger),
        eq(t.tasks.status, "open"),
      ),
    );
}

const countNoShow = (w: WriteCtx, patientId: string, by: 1 | -1) =>
  w.db
    .update(t.patients)
    .set({ noShowCount: sql`greatest(0, ${t.patients.noShowCount} + ${by})` })
    .where(eq(t.patients.id, patientId));

async function onNoShow(w: WriteCtx, appointment: Appointment) {
  if (appointment.patientId) await countNoShow(w, appointment.patientId, 1);
  await startCadence(w, "no_show", {
    appointmentId: appointment.id,
    patientId: appointment.patientId,
    leadId: appointment.leadId,
    planId: appointment.planId,
  });
}

/** A lead whose last live visit is gone can be booked again: it goes back to contacted. */
async function onVisitLost(w: WriteCtx, appointment: Appointment) {
  if (!appointment.leadId) return;
  const lead = await findLead(w, appointment.leadId);
  if (lead.stage !== "visit_booked") return;
  const [live] = await w.db
    .select({ id: t.appointments.id })
    .from(t.appointments)
    .where(
      and(
        eq(t.appointments.leadId, lead.id),
        eq(t.appointments.clinicId, w.clinic.id),
        ne(t.appointments.id, appointment.id),
        inArray(t.appointments.status, ["booked", "confirmed"]),
      ),
    )
    .limit(1);
  if (!live) await setLeadStage(w, lead, "contacted");
}

async function onAttended(w: WriteCtx, appointment: Appointment, day: string) {
  if (appointment.status === "no_show" && appointment.patientId) {
    await countNoShow(w, appointment.patientId, -1);
    await w.db
      .update(t.tasks)
      .set({ status: "cancelled" })
      .where(and(eq(t.tasks.appointmentId, appointment.id), eq(t.tasks.status, "open")));
  }
  if (appointment.leadId) {
    const lead = await findLead(w, appointment.leadId);
    if (lead.stage !== "converted") await setLeadStage(w, lead, "attended");
  }
  if (appointment.planId && appointment.type === "treatment")
    await startTreatment(w, await findPlan(w, appointment.planId));
  if (appointment.patientId) {
    await w.db
      .update(t.patients)
      .set({ status: "active" })
      .where(and(eq(t.patients.id, appointment.patientId), eq(t.patients.status, "lapsed")));
    if (appointment.type === "recall") await advanceRecall(w, appointment, day);
  }
}

/** A recall visit moves the matching schedule forward from the day of the visit. */
async function advanceRecall(w: WriteCtx, appointment: Appointment, day: string) {
  const procedure = appointment.procedureId ? await findProcedure(w, appointment.procedureId) : null;
  const schedules = await w.db
    .select()
    .from(t.recallSchedules)
    .where(and(eq(t.recallSchedules.patientId, appointment.patientId!), eq(t.recallSchedules.isActive, true)))
    .orderBy(asc(t.recallSchedules.dueOn));
  const schedule = schedules.find((s) => s.type === procedure?.recallType) ?? schedules[0];
  if (schedule)
    await w.db
      .update(t.recallSchedules)
      .set({ lastVisitOn: day, dueOn: addMonths(day, schedule.intervalMonths) })
      .where(eq(t.recallSchedules.id, schedule.id));
}

/** Free gaps of at least `minutes` in one chair and professional, for the next `days` clinic days. */
export async function findSlots(
  ctx: Ctx,
  input: { chairId: string; professionalId: string; from: string; minutes: number; days?: number },
) {
  authorize(ctx, "agenda:read");
  const { timezone, opensAt, closesAt } = ctx.clinic;
  const slots: { day: string; time: string }[] = [];
  const now = ctx.now();
  for (let offset = 0; offset < Math.min(input.days ?? 5, 31) && slots.length < 6; offset++) {
    const day = addDays(input.from, offset);
    const { start, end } = dayRange(day, timezone);
    const busy = await ctx.db
      .select({ s: t.appointments.startsAt, e: t.appointments.endsAt })
      .from(t.appointments)
      .where(
        and(
          eq(t.appointments.clinicId, ctx.clinic.id),
          inArray(t.appointments.status, LIVE_STATUSES),
          gte(t.appointments.startsAt, start),
          lt(t.appointments.startsAt, end),
          sql`(${t.appointments.chairId} = ${input.chairId} or ${t.appointments.professionalId} = ${input.professionalId})`,
        ),
      );
    for (let m = minutesOf(opensAt); m + input.minutes <= minutesOf(closesAt) && slots.length < 6; m += 15) {
      const time = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      const from = wallClockToInstant(day, time, timezone);
      if (!from || from < now) continue;
      const to = new Date(from.getTime() + input.minutes * 60_000);
      if (busy.some((b) => b.s < to && b.e > from)) continue;
      slots.push({ day, time });
      m += input.minutes - 15;
    }
  }
  return slots;
}

/** Accepted plans whose patient has nothing booked: the "accepted, not started" leak. */
export async function acceptedWithoutVisit(ctx: Ctx, limit = 6) {
  authorize(ctx, "plans:read");
  const rows = await ctx.db
    .select({
      plan: t.treatmentPlans,
      patient: { firstName: t.patients.firstName, lastName: t.patients.lastName },
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(t.treatmentPlans)
    .innerJoin(t.patients, eq(t.patients.id, t.treatmentPlans.patientId))
    .where(
      and(
        eq(t.treatmentPlans.clinicId, ctx.clinic.id),
        ownPlan(ctx),
        inArray(t.treatmentPlans.stage, ["accepted", "financing_pending", "in_treatment"]),
        ne(t.patients.status, "archived"),
        sql`not exists (select 1 from appointments a where a.patient_id = ${t.patients.id} and a.status in ('booked', 'confirmed') and a.starts_at > ${ctx.now()})`,
      ),
    )
    .orderBy(asc(t.treatmentPlans.acceptedAt))
    .limit(limit);
  return { rows: hideMoney(ctx, rows), total: rows[0]?.total ?? 0 };
}
