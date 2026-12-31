import { and, asc, count, desc, eq, gt, inArray, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { CHANNELS, ROLES } from "@/lib/domain";
import { addDays, today } from "@/lib/time";
import { authorize, can, type Ctx, write, type WriteCtx } from "@/server/context";
import { t } from "@/server/db";
import { AppError } from "@/server/errors";
import * as v from "@/server/validation";
import { findLead } from "./leads";
import { findPatient } from "./patients";
import { findPlan } from "./plans";
import { hideMoney, ownTask } from "./scope";

export const taskInput = z.object({
  title: v.text(160),
  detail: v.optionalText(1000).default(null),
  channel: v.optionalEnum(CHANNELS).default(null),
  dueOn: v.day,
  /** Either a user id or `role:<role>` for a queue. Empty assigns the task to its author. */
  assignee: v.optionalText(60).default(null),
  leadId: v.optionalUuid.default(null),
  patientId: v.optionalUuid.default(null),
  planId: v.optionalUuid.default(null),
});
export type TaskInput = z.input<typeof taskInput>;

export const taskFilters = z.object({
  owner: z.enum(["mine", "all"]).catch("mine"),
  due: z.enum(["today", "overdue", "week", "later", "done"]).catch("today"),
  page: v.page,
});
export type TaskFilters = z.infer<typeof taskFilters>;

/** Tasks assigned to the person, or waiting in the queue of one of their roles. */
function mine(ctx: Ctx): SQL | undefined {
  const roles = [...ctx.actor.roles];
  return or(
    ctx.actor.userId ? eq(t.tasks.assigneeId, ctx.actor.userId) : undefined,
    roles.length > 0 ? and(isNull(t.tasks.assigneeId), inArray(t.tasks.assigneeRole, roles)) : undefined,
  );
}

function dueCondition(due: TaskFilters["due"], day: string): SQL | undefined {
  const open = eq(t.tasks.status, "open");
  switch (due) {
    case "today":
      return and(open, eq(t.tasks.dueOn, day));
    case "overdue":
      return and(open, lt(t.tasks.dueOn, day));
    case "week":
      return and(open, gt(t.tasks.dueOn, day), sql`${t.tasks.dueOn} <= ${addDays(day, 7)}`);
    case "later":
      return and(open, gt(t.tasks.dueOn, addDays(day, 7)));
    case "done":
      return eq(t.tasks.status, "done");
  }
}

export async function listTasks(ctx: Ctx, filters: TaskFilters, limit = v.PAGE_SIZE) {
  authorize(ctx, "tasks:read");
  const day = today(ctx.clinic.timezone, ctx.now());
  // "Everyone" is the clinic under the person's own task permissions; "Mine" narrows it further.
  const teamScope = and(eq(t.tasks.clinicId, ctx.clinic.id), ownTask(ctx));
  const scope = and(teamScope, filters.owner === "mine" ? mine(ctx) : undefined);
  const where = and(scope, dueCondition(filters.due, day));
  const buckets = ["today", "overdue", "week", "later", "done"] as const;
  const countBuckets = async (over: SQL | undefined) => {
    const [counts] = await ctx.db
      .select(
        Object.fromEntries(
          buckets.map((b) => [
            b,
            sql<number>`count(*) filter (where ${dueCondition(b, day)})`.mapWith(Number),
          ]),
        ) as Record<(typeof buckets)[number], SQL<number>>,
      )
      .from(t.tasks)
      .where(over);
    return counts ?? { today: 0, overdue: 0, week: 0, later: 0, done: 0 };
  };
  const [rows, totals, team] = await Promise.all([
    ctx.db
      .select({
        task: t.tasks,
        assignee: t.users.name,
        patient: { firstName: t.patients.firstName, lastName: t.patients.lastName, phone: t.patients.phone },
        lead: { name: t.leads.name, phone: t.leads.phone },
        plan: {
          number: t.treatmentPlans.number,
          title: t.treatmentPlans.title,
          totalCents: t.treatmentPlans.totalCents,
        },
        preferredDayPart: t.appointments.preferredDayPart,
      })
      .from(t.tasks)
      .leftJoin(t.users, eq(t.users.id, t.tasks.assigneeId))
      .leftJoin(t.patients, eq(t.patients.id, t.tasks.patientId))
      .leftJoin(t.leads, eq(t.leads.id, t.tasks.leadId))
      .leftJoin(t.treatmentPlans, eq(t.treatmentPlans.id, t.tasks.planId))
      // The part of the day that suits, kept on the visit a call to give a new date was left for.
      .leftJoin(
        t.appointments,
        and(
          eq(t.appointments.id, t.tasks.appointmentId),
          eq(t.appointments.clinicId, t.tasks.clinicId),
          isNull(t.tasks.cadenceTrigger),
        ),
      )
      .where(where)
      .orderBy(filters.due === "done" ? desc(t.tasks.completedAt) : asc(t.tasks.dueOn), asc(t.tasks.id))
      .limit(limit)
      .offset((filters.page - 1) * limit),
    countBuckets(scope),
    // What "Everyone" would count, so an empty "Mine" tab can say the team still has work there.
    filters.owner === "mine" ? countBuckets(teamScope) : null,
  ]);
  const seesLeads = can(ctx, "leads:read");
  const visible = rows.map((row) => (seesLeads ? row : { ...row, lead: null }));
  return { rows: hideMoney(ctx, visible), counts: totals, team, total: totals[filters.due] };
}
export type TaskRow = Awaited<ReturnType<typeof listTasks>>["rows"][number];

/** How many tasks "Everyone" has in an open tab where the person has none of their own; 0 when there is nothing to point at. */
export function teamOnlyCount(
  filters: TaskFilters,
  tasks: Pick<Awaited<ReturnType<typeof listTasks>>, "counts" | "team">,
): number {
  if (filters.owner !== "mine" || filters.due === "done" || tasks.counts[filters.due] > 0) return 0;
  return tasks.team?.[filters.due] ?? 0;
}

export async function openTasksFor(
  ctx: Ctx,
  subject: { patientId: string } | { leadId: string } | { planId: string },
) {
  authorize(ctx, "tasks:read");
  const target =
    "patientId" in subject
      ? eq(t.tasks.patientId, subject.patientId)
      : "leadId" in subject
        ? eq(t.tasks.leadId, subject.leadId)
        : eq(t.tasks.planId, subject.planId);
  return ctx.db
    .select({ task: t.tasks, assignee: t.users.name })
    .from(t.tasks)
    .leftJoin(t.users, eq(t.users.id, t.tasks.assigneeId))
    .where(and(eq(t.tasks.clinicId, ctx.clinic.id), ownTask(ctx), target, eq(t.tasks.status, "open")))
    .orderBy(asc(t.tasks.dueOn));
}

export async function createTask(ctx: Ctx | WriteCtx, input: TaskInput) {
  authorize(ctx, "tasks:write");
  const { assignee, ...data } = taskInput.parse(input);
  return write(ctx, async (w) => {
    if (data.leadId) await findLead(w, data.leadId);
    if (data.patientId) await findPatient(w, data.patientId);
    if (data.planId) await findPlan(w, data.planId);
    const role = assignee?.startsWith("role:") ? z.enum(ROLES).parse(assignee.slice(5)) : null;
    const assigneeId = role ? null : (assignee ?? w.actor.userId);
    if (assigneeId) {
      const [user] = await w.db
        .select({ id: t.users.id })
        .from(t.users)
        .where(
          and(
            eq(t.users.id, v.uuid.parse(assigneeId)),
            eq(t.users.clinicId, w.clinic.id),
            eq(t.users.isActive, true),
          ),
        );
      if (!user) throw new AppError("not_found", {}, "assignee");
    }
    const [task] = await w.db
      .insert(t.tasks)
      .values({ ...data, assigneeId, assigneeRole: role, clinicId: w.clinic.id, createdBy: w.actor.userId })
      .returning();
    if (!task) throw new AppError("conflict");
    w.audit({
      action: "task.created",
      entity: "task",
      entityId: task.id,
      patientId: task.patientId,
      changes: { title: task.title, dueOn: task.dueOn },
    });
    if (task.planId) await refreshPlanFollowup(w, task.planId);
    return task;
  });
}

async function openTask(w: WriteCtx, id: string) {
  const [task] = z.uuid().safeParse(id).success
    ? await w.db
        .select()
        .from(t.tasks)
        .where(and(eq(t.tasks.id, id), eq(t.tasks.clinicId, w.clinic.id), ownTask(w)))
        .for("update")
    : [];
  if (!task) throw new AppError("not_found");
  if (task.status !== "open") throw new AppError("status_not_allowed");
  return task;
}

/** The next open follow-up of the same quote becomes the date shown on its card. */
async function refreshPlanFollowup(w: WriteCtx, planId: string) {
  if (!can(w, "plans:read")) return;
  const [next] = await w.db
    .select({ dueOn: t.tasks.dueOn })
    .from(t.tasks)
    .where(and(eq(t.tasks.planId, planId), eq(t.tasks.status, "open")))
    .orderBy(asc(t.tasks.dueOn))
    .limit(1);
  await w.db
    .update(t.treatmentPlans)
    .set({ nextFollowupOn: next?.dueOn ?? null })
    .where(
      and(eq(t.treatmentPlans.id, planId), inArray(t.treatmentPlans.stage, ["presented", "negotiation"])),
    );
}

export async function completeTask(ctx: Ctx, id: string, outcome: unknown) {
  authorize(ctx, "tasks:write");
  const result = v.optionalText(300).parse(outcome);
  return write(ctx, async (w) => {
    const task = await openTask(w, id);
    await w.db
      .update(t.tasks)
      .set({ status: "done", outcome: result, completedAt: w.now(), completedBy: w.actor.userId })
      .where(eq(t.tasks.id, id));
    w.audit({ action: "task.completed", entity: "task", entityId: id, patientId: task.patientId });
    if (task.patientId || task.leadId) {
      w.activity({
        type: "task.completed",
        patientId: task.patientId,
        leadId: task.leadId,
        planId: task.planId,
        payload: { title: task.title, outcome: result },
      });
    }
    if (task.planId) await refreshPlanFollowup(w, task.planId);
  });
}

export async function postponeTask(ctx: Ctx, id: string, dueOn: unknown) {
  authorize(ctx, "tasks:write");
  const next = v.day.parse(dueOn);
  return write(ctx, async (w) => {
    const task = await openTask(w, id);
    await w.db.update(t.tasks).set({ dueOn: next }).where(eq(t.tasks.id, id));
    w.audit({
      action: "task.postponed",
      entity: "task",
      entityId: id,
      patientId: task.patientId,
      changes: { dueOn: { from: task.dueOn, to: next } },
    });
    if (task.planId) await refreshPlanFollowup(w, task.planId);
  });
}

/** Number shown beside "Tasks" in the navigation: due today or late. */
export async function dueTaskCount(ctx: Ctx): Promise<number> {
  if (!can(ctx, "tasks:read")) return 0;
  const day = today(ctx.clinic.timezone, ctx.now());
  const [row] = await ctx.db
    .select({ n: count() })
    .from(t.tasks)
    .where(
      and(
        eq(t.tasks.clinicId, ctx.clinic.id),
        ownTask(ctx),
        mine(ctx),
        eq(t.tasks.status, "open"),
        sql`${t.tasks.dueOn} <= ${day}`,
      ),
    );
  return row?.n ?? 0;
}
