import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { CADENCE_TRIGGERS, type CadenceTrigger, CHANNELS, ROLES } from "@/lib/domain";
import { addDays, type Day, today, weekday } from "@/lib/time";
import { authorize, type Ctx, write, type WriteCtx } from "@/server/context";
import { t } from "@/server/db";
import { AppError } from "@/server/errors";
import * as v from "@/server/validation";

export interface CadenceSubject {
  leadId?: string | null;
  patientId?: string | null;
  planId?: string | null;
  appointmentId?: string | null;
}

/** Due date of a step counted from the day the cadence starts. A weekend day moves to the following Monday. */
export function stepDueOn(start: Day, offsetDays: number, skipWeekends: boolean): Day {
  const due = addDays(start, offsetDays);
  const day = weekday(due);
  return skipWeekends && day >= 6 ? addDays(due, 8 - day) : due;
}

/** Creates the tasks of the clinic's cadence for this event, if it is switched on. */
export async function startCadence(w: WriteCtx, trigger: CadenceTrigger, subject: CadenceSubject) {
  const steps = await w.db
    .select({ step: t.cadenceSteps, skipWeekends: t.cadenceTemplates.skipWeekends })
    .from(t.cadenceSteps)
    .innerJoin(t.cadenceTemplates, eq(t.cadenceTemplates.id, t.cadenceSteps.templateId))
    .where(
      and(
        eq(t.cadenceTemplates.clinicId, w.clinic.id),
        eq(t.cadenceTemplates.trigger, trigger),
        eq(t.cadenceTemplates.isActive, true),
      ),
    )
    .orderBy(asc(t.cadenceSteps.offsetDays));
  if (steps.length === 0) return [];
  const start = today(w.clinic.timezone, w.now());
  return w.db
    .insert(t.tasks)
    .values(
      steps.map(({ step, skipWeekends }) => ({
        ...subject,
        clinicId: w.clinic.id,
        title: step.title,
        channel: step.channel,
        dueOn: stepDueOn(start, step.offsetDays, skipWeekends),
        assigneeRole: step.assigneeRole,
        cadenceTrigger: trigger,
        createdBy: w.actor.userId,
      })),
    )
    .returning({ id: t.tasks.id, dueOn: t.tasks.dueOn });
}

/** Stops the remaining tasks of a cadence, for example when a quote is accepted. */
export async function cancelCadence(
  w: WriteCtx,
  trigger: CadenceTrigger,
  subject: { leadId: string } | { planId: string } | { patientId: string },
) {
  const target =
    "leadId" in subject
      ? eq(t.tasks.leadId, subject.leadId)
      : "planId" in subject
        ? eq(t.tasks.planId, subject.planId)
        : eq(t.tasks.patientId, subject.patientId);
  await w.db
    .update(t.tasks)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(t.tasks.clinicId, w.clinic.id),
        target,
        eq(t.tasks.cadenceTrigger, trigger),
        eq(t.tasks.status, "open"),
      ),
    );
}

export async function listCadences(ctx: Ctx) {
  authorize(ctx, "settings:manage");
  const [templates, steps] = await Promise.all([
    ctx.db.select().from(t.cadenceTemplates).where(eq(t.cadenceTemplates.clinicId, ctx.clinic.id)),
    ctx.db
      .select()
      .from(t.cadenceSteps)
      .where(eq(t.cadenceSteps.clinicId, ctx.clinic.id))
      .orderBy(asc(t.cadenceSteps.offsetDays)),
  ]);
  return CADENCE_TRIGGERS.flatMap((trigger) => {
    const template = templates.find((row) => row.trigger === trigger);
    return template ? [{ ...template, steps: steps.filter((step) => step.templateId === template.id) }] : [];
  });
}

const stepInput = z.object({
  offsetDays: v.integer(0, 365),
  channel: z.enum(CHANNELS, "required"),
  title: v.text(120),
  assigneeRole: z.enum(ROLES, "required"),
});

async function findTemplate(ctx: Ctx, id: string) {
  const [row] = await ctx.db
    .select()
    .from(t.cadenceTemplates)
    .where(and(eq(t.cadenceTemplates.id, v.uuid.parse(id)), eq(t.cadenceTemplates.clinicId, ctx.clinic.id)));
  if (!row) throw new AppError("not_found");
  return row;
}

export async function updateCadence(
  ctx: Ctx,
  id: string,
  input: { isActive?: unknown; skipWeekends?: unknown },
) {
  authorize(ctx, "settings:manage");
  const data = z.object({ isActive: v.checkbox, skipWeekends: v.checkbox }).parse(input);
  return write(ctx, async (w) => {
    await findTemplate(w, id);
    await w.db.update(t.cadenceTemplates).set(data).where(eq(t.cadenceTemplates.id, id));
    w.audit({ action: "cadence.updated", entity: "cadence", entityId: id, changes: data });
  });
}

export async function addCadenceStep(ctx: Ctx, templateId: string, input: z.input<typeof stepInput>) {
  authorize(ctx, "settings:manage");
  const data = stepInput.parse(input);
  return write(ctx, async (w) => {
    const template = await findTemplate(w, templateId);
    const inserted = await w.db
      .insert(t.cadenceSteps)
      .values({ ...data, clinicId: w.clinic.id, templateId: template.id })
      .onConflictDoNothing()
      .returning();
    if (inserted.length === 0) throw new AppError("conflict", {}, "offsetDays");
    w.audit({ action: "cadence.step_added", entity: "cadence", entityId: templateId, changes: data });
  });
}

export async function removeCadenceStep(ctx: Ctx, stepId: string) {
  authorize(ctx, "settings:manage");
  return write(ctx, async (w) => {
    const [step] = await w.db
      .delete(t.cadenceSteps)
      .where(and(eq(t.cadenceSteps.id, v.uuid.parse(stepId)), eq(t.cadenceSteps.clinicId, w.clinic.id)))
      .returning();
    if (!step) throw new AppError("not_found");
    w.audit({
      action: "cadence.step_removed",
      entity: "cadence",
      entityId: step.templateId,
      changes: { offsetDays: step.offsetDays, title: step.title },
    });
  });
}
