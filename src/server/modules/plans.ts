import { and, asc, desc, eq, getTableColumns, inArray, isNull, max, sql, sum } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import {
  CHANNELS,
  FINANCING_STATUSES,
  PAYMENT_METHODS,
  PLAN_LOST_REASONS,
  type PlanStage,
  type VersionStatus,
} from "@/lib/domain";
import { checkAnatomy, SURFACES } from "@/lib/fdi";
import { lineTotals } from "@/lib/money";
import { addDays, addMonths, today } from "@/lib/time";
import { diff } from "@/server/audit";
import { authorize, can, type Ctx, write, type WriteCtx } from "@/server/context";
import { t } from "@/server/db";
import { AppError } from "@/server/errors";
import { canOwnPlans } from "@/server/permissions";
import * as v from "@/server/validation";
import { rolesOf } from "../auth/sessions";
import { cancelCadence, startCadence } from "./cadences";
import { findProcedure, usablePriceLists } from "./catalogue";
import { findPatient } from "./patients";
import { hideMoney, ownPlan } from "./scope";

type Plan = typeof t.treatmentPlans.$inferSelect;
type Version = typeof t.planVersions.$inferSelect;

/** Spanish law forbids cash payments of 1,000 € or more to a business (Ley 7/2012 art. 7). */
export const CASH_LIMIT_CENTS = 100_000;
export const LOST_STAGES: readonly PlanStage[] = ["rejected", "expired"];
const ACCEPTED_STAGES: readonly PlanStage[] = ["accepted", "financing_pending", "in_treatment", "finished"];
const canceller = alias(t.users, "canceller");

export async function findPlan(ctx: Ctx, id: string): Promise<Plan> {
  const [plan] = z.uuid().safeParse(id).success
    ? await ctx.db
        .select()
        .from(t.treatmentPlans)
        .where(and(eq(t.treatmentPlans.id, id), eq(t.treatmentPlans.clinicId, ctx.clinic.id), ownPlan(ctx)))
    : [];
  if (!plan) throw new AppError("not_found");
  return plan;
}

const versionsOf = (ctx: Ctx, planId: string) =>
  ctx.db
    .select()
    .from(t.planVersions)
    .where(and(eq(t.planVersions.planId, planId), eq(t.planVersions.clinicId, ctx.clinic.id)))
    .orderBy(desc(t.planVersions.version));

/** One version with its alternatives, phases and lines, and the totals of each alternative. */
export async function loadVersion(ctx: Ctx, version: Version) {
  const alternatives = await ctx.db
    .select()
    .from(t.planAlternatives)
    .where(eq(t.planAlternatives.versionId, version.id))
    .orderBy(asc(t.planAlternatives.label));
  const alternativeIds = alternatives.map((a) => a.id);
  const phases = alternativeIds.length
    ? await ctx.db
        .select()
        .from(t.planPhases)
        .where(inArray(t.planPhases.alternativeId, alternativeIds))
        .orderBy(asc(t.planPhases.position))
    : [];
  const phaseIds = phases.map((p) => p.id);
  const lines = phaseIds.length
    ? await ctx.db
        .select()
        .from(t.planLines)
        .where(inArray(t.planLines.phaseId, phaseIds))
        .orderBy(asc(t.planLines.position))
    : [];
  return {
    ...version,
    alternatives: alternatives.map((alternative) => {
      const own = phases
        .filter((phase) => phase.alternativeId === alternative.id)
        .map((phase) => {
          const phaseLines = lines.filter((line) => line.phaseId === phase.id);
          return {
            ...phase,
            lines: phaseLines,
            totalCents: phaseLines.reduce((s, l) => s + l.totalCents, 0),
          };
        });
      return { ...alternative, phases: own, totals: totalsOf(own.flatMap((phase) => phase.lines)) };
    }),
  };
}
export type LoadedVersion = Awaited<ReturnType<typeof loadVersion>>;
export type LoadedAlternative = LoadedVersion["alternatives"][number];
export type PlanLine = typeof t.planLines.$inferSelect;

export function totalsOf(lines: PlanLine[]) {
  const totals = { grossCents: 0, discountCents: 0, insurerCents: 0, patientCents: 0, taxableCents: 0 };
  for (const line of lines) {
    const { gross, discount } = lineTotals(line);
    totals.grossCents += gross;
    totals.discountCents += discount;
    totals.insurerCents += line.insurerCents;
    totals.patientCents += line.totalCents;
    if (line.vatRegime === "standard_21") totals.taxableCents += line.totalCents;
  }
  return totals;
}

export async function getPlan(ctx: Ctx, id: string, versionNumber?: number) {
  authorize(ctx, "plans:read");
  const plan = await findPlan(ctx, id);
  const versions = await versionsOf(ctx, id);
  const shown = versions.find((row) => row.version === versionNumber) ?? versions[0];
  if (!shown) throw new AppError("not_found");
  const person = (userId: string | null) =>
    userId
      ? ctx.db
          .select({ id: t.users.id, name: t.users.name, licenceNumber: t.users.licenceNumber })
          .from(t.users)
          .where(and(eq(t.users.id, userId), eq(t.users.clinicId, ctx.clinic.id)))
          .then((r) => r[0] ?? null)
      : null;
  const [version, patient, dentist, presenter, acceptances, schedule, payments, financing, done] =
    await Promise.all([
      loadVersion(ctx, shown),
      findPatient(ctx, plan.patientId),
      person(plan.dentistId),
      person(plan.presenterId),
      ctx.db
        .select({ acceptance: t.planAcceptances, recordedBy: t.users.name })
        .from(t.planAcceptances)
        .innerJoin(t.users, eq(t.users.id, t.planAcceptances.recordedBy))
        .where(eq(t.planAcceptances.planId, id))
        .orderBy(desc(t.planAcceptances.acceptedAt)),
      ctx.db
        .select()
        .from(t.paymentScheduleItems)
        .where(eq(t.paymentScheduleItems.planId, id))
        .orderBy(asc(t.paymentScheduleItems.dueOn), asc(t.paymentScheduleItems.id)),
      ctx.db
        .select({ ...getTableColumns(t.payments), cancelledByName: canceller.name })
        .from(t.payments)
        .leftJoin(canceller, eq(canceller.id, t.payments.cancelledBy))
        .where(eq(t.payments.planId, id))
        .orderBy(desc(t.payments.receivedOn), desc(t.payments.createdAt)),
      ctx.db
        .select()
        .from(t.financingContracts)
        .where(eq(t.financingContracts.planId, id))
        .orderBy(desc(t.financingContracts.createdAt)),
      workDone(ctx, id),
    ]);
  if (!can(ctx, "money:read")) {
    const hidden = { schedule: [], payments: [], financing: [], paidCents: 0, doneCents: 0 };
    return hideMoney(ctx, {
      ...{ plan, versions, version, patient, dentist, presenter, acceptances },
      ...hidden,
    });
  }
  const paidCents = payments.reduce((s, p) => (p.cancelledAt ? s : s + p.amountCents), 0);
  return {
    plan,
    versions,
    version,
    patient,
    dentist,
    presenter,
    acceptances,
    schedule,
    payments,
    financing,
    paidCents,
    doneCents: done,
  };
}
export type PlanDetail = Awaited<ReturnType<typeof getPlan>>;

/** Value of the accepted lines already carried out in the version in force. */
async function workDone(ctx: Ctx, planId: string): Promise<number> {
  const [row] = await ctx.db
    .select({ cents: sum(t.planLines.totalCents).mapWith(Number) })
    .from(t.planLines)
    .innerJoin(t.planPhases, eq(t.planPhases.id, t.planLines.phaseId))
    .innerJoin(t.planAcceptances, eq(t.planAcceptances.alternativeId, t.planPhases.alternativeId))
    .innerJoin(t.planVersions, eq(t.planVersions.id, t.planAcceptances.versionId))
    .where(
      and(
        eq(t.planAcceptances.planId, planId),
        sql`${t.planLines.doneAt} is not null`,
        sql`${t.planVersions.version} = (select max(x.version) from plan_versions x where x.plan_id = ${planId} and x.status = 'accepted')`,
      ),
    );
  return row?.cents ?? 0;
}

export async function patientPlans(ctx: Ctx, patientId: string) {
  authorize(ctx, "plans:read");
  await findPatient(ctx, patientId);
  const rows = await ctx.db
    .select({ plan: t.treatmentPlans, dentist: t.users.name })
    .from(t.treatmentPlans)
    .innerJoin(t.users, eq(t.users.id, t.treatmentPlans.dentistId))
    .where(
      and(
        eq(t.treatmentPlans.patientId, patientId),
        eq(t.treatmentPlans.clinicId, ctx.clinic.id),
        ownPlan(ctx),
      ),
    )
    .orderBy(desc(t.treatmentPlans.createdAt));
  return hideMoney(ctx, rows);
}

// ───────────────────────────────────────────────────────────── drafting

export const planInput = z.object({
  patientId: v.uuid,
  title: v.text(120),
  dentistId: v.uuid,
  presenterId: v.optionalUuid.default(null),
});

async function checkDentist(ctx: Ctx, userId: string) {
  const [user] = await ctx.db
    .select({ id: t.users.id })
    .from(t.users)
    .where(and(eq(t.users.id, userId), eq(t.users.clinicId, ctx.clinic.id), eq(t.users.isActive, true)));
  if (!user || !canOwnPlans(await rolesOf(ctx.db, userId)))
    throw new AppError("dentist_required", {}, "dentistId");
  if (ctx.actor.roles.length > 0 && ownPlan(ctx) && userId !== ctx.actor.userId)
    throw new AppError("forbidden");
}

export async function createPlan(ctx: Ctx, input: z.input<typeof planInput>) {
  authorize(ctx, "plans:write");
  const data = planInput.parse(input);
  return write(ctx, async (w) => {
    await findPatient(w, data.patientId);
    await checkDentist(w, data.dentistId);
    await w.db.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`plan-number:${w.clinic.id}`}, 0))`,
    );
    const [last] = await w.db
      .select({ n: max(t.treatmentPlans.number) })
      .from(t.treatmentPlans)
      .where(eq(t.treatmentPlans.clinicId, w.clinic.id));
    const [lead] = await w.db
      .select({ id: t.leads.id })
      .from(t.leads)
      .where(and(eq(t.leads.patientId, data.patientId), eq(t.leads.clinicId, w.clinic.id)))
      .limit(1);
    const [plan] = await w.db
      .insert(t.treatmentPlans)
      .values({
        ...data,
        clinicId: w.clinic.id,
        number: (last?.n ?? 0) + 1,
        leadId: lead?.id ?? null,
        createdBy: w.actor.userId,
        createdAt: w.now(),
        stageChangedAt: w.now(),
      })
      .returning();
    if (!plan) throw new AppError("conflict");
    const validUntil = addDays(today(w.clinic.timezone, w.now()), w.clinic.quoteValidityDays);
    const [version] = await w.db
      .insert(t.planVersions)
      .values({ clinicId: w.clinic.id, planId: plan.id, version: 1, validUntil, createdBy: w.actor.userId })
      .returning();
    if (!version) throw new AppError("conflict");
    await insertAlternative(w, version.id, "A", data.title, true);
    w.audit({
      action: "plan.created",
      entity: "plan",
      entityId: plan.id,
      patientId: plan.patientId,
      changes: { number: plan.number, dentistId: plan.dentistId },
    });
    w.activity({
      type: "plan.created",
      patientId: plan.patientId,
      planId: plan.id,
      payload: { number: plan.number, title: plan.title },
    });
    return plan;
  });
}

async function insertAlternative(
  w: WriteCtx,
  versionId: string,
  label: string,
  title: string,
  isActive: boolean,
) {
  const [alternative] = await w.db
    .insert(t.planAlternatives)
    .values({ clinicId: w.clinic.id, versionId, label, title, isActive })
    .returning();
  if (!alternative) throw new AppError("conflict");
  await w.db
    .insert(t.planPhases)
    .values({ clinicId: w.clinic.id, alternativeId: alternative.id, position: 1, name: "1" });
  return alternative;
}

/** The editable version of a plan. Fails when the current quote is already presented. */
async function draftOf(w: WriteCtx, planId: string) {
  const plan = await findPlan(w, planId);
  const [draft] = (await versionsOf(w, planId)).filter((version) => version.status === "draft");
  if (!draft) throw new AppError("plan_not_draft");
  return { plan, draft };
}

/** Finds a child of the draft, so an id from another plan or another clinic is simply not found. */
async function inDraft(w: WriteCtx, planId: string) {
  const { plan, draft } = await draftOf(w, planId);
  const version = await loadVersion(w, draft);
  const missing = () => new AppError("not_found");
  return {
    plan,
    version,
    alternative: (id: string) => version.alternatives.find((a) => a.id === id) ?? raise(missing()),
    phase: (id: string) =>
      version.alternatives.flatMap((a) => a.phases).find((p) => p.id === id) ?? raise(missing()),
    line: (id: string) =>
      version.alternatives.flatMap((a) => a.phases.flatMap((p) => p.lines)).find((l) => l.id === id) ??
      raise(missing()),
  };
}
function raise(error: Error): never {
  throw error;
}

/** Keeps the amount shown on boards and lists equal to the active alternative of the version in force. */
async function refreshTotal(w: WriteCtx, plan: Plan) {
  if (plan.acceptedAt) return;
  const [row] = await w.db
    .select({ cents: sum(t.planLines.totalCents).mapWith(Number) })
    .from(t.planLines)
    .innerJoin(t.planPhases, eq(t.planPhases.id, t.planLines.phaseId))
    .innerJoin(
      t.planAlternatives,
      and(eq(t.planAlternatives.id, t.planPhases.alternativeId), eq(t.planAlternatives.isActive, true)),
    )
    .innerJoin(t.planVersions, eq(t.planVersions.id, t.planAlternatives.versionId))
    .where(
      and(
        eq(t.planVersions.planId, plan.id),
        sql`${t.planVersions.version} = (select max(x.version) from plan_versions x where x.plan_id = ${plan.id})`,
      ),
    );
  await w.db
    .update(t.treatmentPlans)
    .set({ totalCents: row?.cents ?? 0 })
    .where(eq(t.treatmentPlans.id, plan.id));
}

export async function updatePlanDetails(
  ctx: Ctx,
  planId: string,
  input: {
    title?: string;
    dentistId?: string;
    presenterId?: string | null;
    validUntil?: string | null;
    paymentTerms?: string | null;
  },
) {
  authorize(ctx, "plans:write");
  const data = z
    .object({
      title: v.text(120),
      dentistId: v.uuid,
      presenterId: v.optionalUuid,
      validUntil: v.day,
      paymentTerms: v.optionalText(500),
    })
    .parse(input);
  return write(ctx, async (w) => {
    const { plan, draft } = await draftOf(w, planId);
    await checkDentist(w, data.dentistId);
    const { validUntil, paymentTerms, ...rest } = data;
    await w.db.update(t.treatmentPlans).set(rest).where(eq(t.treatmentPlans.id, planId));
    await w.db
      .update(t.planVersions)
      .set({ validUntil, paymentTerms })
      .where(eq(t.planVersions.id, draft.id));
    w.audit({
      action: "plan.updated",
      entity: "plan",
      entityId: planId,
      patientId: plan.patientId,
      changes: {
        ...diff<Record<string, unknown>>(plan, rest),
        ...diff<Record<string, unknown>>(draft, { validUntil, paymentTerms }),
      },
    });
  });
}

export async function addAlternative(ctx: Ctx, planId: string, title: string) {
  authorize(ctx, "plans:write");
  const name = v.text(120).parse(title);
  return write(ctx, async (w) => {
    const { plan, version } = await inDraft(w, planId);
    const last = version.alternatives.at(-1)?.label ?? "@";
    if (version.alternatives.length >= 5) throw new AppError("conflict");
    const alternative = await insertAlternative(
      w,
      version.id,
      String.fromCharCode(last.charCodeAt(0) + 1),
      name,
      version.alternatives.length === 0,
    );
    w.audit({
      action: "plan.alternative_added",
      entity: "plan",
      entityId: planId,
      patientId: plan.patientId,
      changes: { label: alternative.label },
    });
    return alternative;
  });
}

export async function removeAlternative(ctx: Ctx, planId: string, alternativeId: string) {
  authorize(ctx, "plans:write");
  return write(ctx, async (w) => {
    const draft = await inDraft(w, planId);
    const alternative = draft.alternative(alternativeId);
    if (alternative.isActive) throw new AppError("conflict");
    const phaseIds = alternative.phases.map((p) => p.id);
    if (phaseIds.length) {
      await w.db.delete(t.planLines).where(inArray(t.planLines.phaseId, phaseIds));
      await w.db.delete(t.planPhases).where(inArray(t.planPhases.id, phaseIds));
    }
    await w.db.delete(t.planAlternatives).where(eq(t.planAlternatives.id, alternativeId));
    w.audit({
      action: "plan.alternative_removed",
      entity: "plan",
      entityId: planId,
      patientId: draft.plan.patientId,
      changes: { label: alternative.label },
    });
  });
}

/** The active alternative is the one the clinic recommends; its total is the amount of the plan. */
export async function activateAlternative(ctx: Ctx, planId: string, alternativeId: string) {
  authorize(ctx, "plans:write");
  return write(ctx, async (w) => {
    const draft = await inDraft(w, planId);
    const alternative = draft.alternative(alternativeId);
    await w.db
      .update(t.planAlternatives)
      .set({ isActive: false })
      .where(eq(t.planAlternatives.versionId, draft.version.id));
    await w.db
      .update(t.planAlternatives)
      .set({ isActive: true })
      .where(eq(t.planAlternatives.id, alternativeId));
    await refreshTotal(w, draft.plan);
    w.audit({
      action: "plan.alternative_activated",
      entity: "plan",
      entityId: planId,
      patientId: draft.plan.patientId,
      changes: { label: alternative.label },
    });
  });
}

export async function savePhase(
  ctx: Ctx,
  planId: string,
  input: { alternativeId: string; phaseId?: string | null; name: string },
) {
  authorize(ctx, "plans:write");
  const data = z
    .object({ alternativeId: v.uuid, phaseId: v.optionalUuid.default(null), name: v.text(80) })
    .parse(input);
  return write(ctx, async (w) => {
    const draft = await inDraft(w, planId);
    const alternative = draft.alternative(data.alternativeId);
    if (data.phaseId) {
      await w.db
        .update(t.planPhases)
        .set({ name: data.name })
        .where(eq(t.planPhases.id, draft.phase(data.phaseId).id));
    } else {
      await w.db.insert(t.planPhases).values({
        clinicId: w.clinic.id,
        alternativeId: alternative.id,
        position: (alternative.phases.at(-1)?.position ?? 0) + 1,
        name: data.name,
      });
    }
    w.audit({
      action: "plan.phase_saved",
      entity: "plan",
      entityId: planId,
      patientId: draft.plan.patientId,
      changes: { name: data.name },
    });
  });
}

export async function removePhase(ctx: Ctx, planId: string, phaseId: string) {
  authorize(ctx, "plans:write");
  return write(ctx, async (w) => {
    const draft = await inDraft(w, planId);
    const phase = draft.phase(phaseId);
    if (draft.alternative(phase.alternativeId).phases.length === 1) throw new AppError("conflict");
    await w.db.delete(t.planLines).where(eq(t.planLines.phaseId, phaseId));
    await w.db.delete(t.planPhases).where(eq(t.planPhases.id, phaseId));
    await refreshTotal(w, draft.plan);
    w.audit({
      action: "plan.phase_removed",
      entity: "plan",
      entityId: planId,
      patientId: draft.plan.patientId,
      changes: { name: phase.name },
    });
  });
}

export const lineInput = z.object({
  phaseId: v.uuid,
  procedureId: v.uuid,
  priceListId: v.uuid,
  tooth: z
    .preprocess(
      (x) => (x === "" || x === undefined ? null : x),
      z.coerce.number("tooth_invalid").int("tooth_invalid").nullable(),
    )
    .default(null),
  surfaces: v.list(z.enum(SURFACES)).default([]),
  quantity: v.integer(1, 99).default(1),
  /** Leave out to use the price list. */
  unitPrice: z.preprocess((x) => (x === "" || x === undefined ? null : x), v.cents.nullable()).default(null),
  discount: v.percentBps.default(0),
  insurerPays: z.preprocess((x) => (x === "" || x === undefined ? 0 : x), v.cents).default(0),
});
export type LineInput = z.input<typeof lineInput>;

export async function saveLine(ctx: Ctx, planId: string, lineId: string | null, input: LineInput) {
  authorize(ctx, "plans:write");
  const data = lineInput.parse(input);
  return write(ctx, async (w) => {
    const draft = await inDraft(w, planId);
    const phase = draft.phase(data.phaseId);
    const procedure = await findProcedure(w, data.procedureId);
    const problem = checkAnatomy(procedure.unit, data.tooth, data.surfaces);
    if (problem) throw new AppError(problem, {}, "tooth");
    const patient = await findPatient(w, draft.plan.patientId);
    const list = (await usablePriceLists(w, patient.insurerId)).find((row) => row.id === data.priceListId);
    if (!list) throw new AppError("not_found", {}, "priceListId");
    const [item] = await w.db
      .select()
      .from(t.priceListItems)
      .where(and(eq(t.priceListItems.priceListId, list.id), eq(t.priceListItems.procedureId, procedure.id)));
    const unitPriceCents = data.unitPrice ?? item?.priceCents;
    if (unitPriceCents === undefined) throw new AppError("price_missing", {}, "unitPrice");
    const money = {
      unitPriceCents,
      quantity: data.quantity,
      discountBps: data.discount,
      insurerCents: data.insurerPays,
    };
    const totals = lineTotals(money);
    if (data.insurerPays > totals.net) throw new AppError("insurer_exceeds_total", {}, "insurerPays");
    const row = {
      ...money,
      phaseId: phase.id,
      procedureId: procedure.id,
      priceListId: list.id,
      code: procedure.code,
      nameEn: procedure.nameEn,
      nameEs: procedure.nameEs,
      unit: procedure.unit,
      vatRegime: procedure.vatRegime,
      tooth: data.tooth,
      surfaces: data.surfaces as string[],
      totalCents: totals.patient,
    };
    if (lineId)
      await w.db
        .update(t.planLines)
        .set(row)
        .where(eq(t.planLines.id, draft.line(lineId).id));
    else
      await w.db
        .insert(t.planLines)
        .values({ ...row, clinicId: w.clinic.id, position: (phase.lines.at(-1)?.position ?? 0) + 1 });
    await refreshTotal(w, draft.plan);
    w.audit({
      action: lineId ? "plan.line_updated" : "plan.line_added",
      entity: "plan",
      entityId: planId,
      patientId: draft.plan.patientId,
      changes: {
        code: row.code,
        tooth: row.tooth,
        quantity: row.quantity,
        unitPriceCents,
        discountBps: row.discountBps,
        totalCents: row.totalCents,
      },
    });
  });
}

export async function removeLine(ctx: Ctx, planId: string, lineId: string) {
  authorize(ctx, "plans:write");
  return write(ctx, async (w) => {
    const draft = await inDraft(w, planId);
    const line = draft.line(lineId);
    await w.db.delete(t.planLines).where(eq(t.planLines.id, line.id));
    await refreshTotal(w, draft.plan);
    w.audit({
      action: "plan.line_removed",
      entity: "plan",
      entityId: planId,
      patientId: draft.plan.patientId,
      changes: { code: line.code, tooth: line.tooth },
    });
  });
}

/**
 * Starts a new version from the latest one. The previous quote stays exactly as it was given to the patient.
 * Work already carried out is carried over.
 */
export async function createNewVersion(ctx: Ctx, planId: string) {
  authorize(ctx, "plans:write");
  return write(ctx, async (w) => {
    const plan = await findPlan(w, planId);
    if (plan.stage === "finished") throw new AppError("plan_locked");
    const [latest] = await versionsOf(w, planId);
    if (!latest) throw new AppError("not_found");
    if (latest.status === "draft") throw new AppError("plan_has_draft");
    const source = await loadVersion(w, latest);
    const [copy] = await w.db
      .insert(t.planVersions)
      .values({
        clinicId: w.clinic.id,
        planId,
        version: latest.version + 1,
        validUntil: addDays(today(w.clinic.timezone, w.now()), w.clinic.quoteValidityDays),
        paymentTerms: latest.paymentTerms,
        createdBy: w.actor.userId,
      })
      .returning();
    if (!copy) throw new AppError("conflict");
    for (const alternative of source.alternatives) {
      const [a] = await w.db
        .insert(t.planAlternatives)
        .values({
          clinicId: w.clinic.id,
          versionId: copy.id,
          label: alternative.label,
          title: alternative.title,
          isActive: alternative.isActive,
        })
        .returning();
      for (const phase of alternative.phases) {
        const [p] = await w.db
          .insert(t.planPhases)
          .values({ clinicId: w.clinic.id, alternativeId: a!.id, position: phase.position, name: phase.name })
          .returning();
        if (phase.lines.length === 0) continue;
        await w.db.insert(t.planLines).values(
          phase.lines.map(({ id, ...line }) => ({
            ...line,
            phaseId: p!.id,
            originLineId: line.originLineId ?? id,
            decision: line.doneAt ? line.decision : ("pending" as const),
          })),
        );
      }
    }
    w.audit({
      action: "plan.version_created",
      entity: "plan",
      entityId: planId,
      patientId: plan.patientId,
      changes: { version: copy.version },
    });
    w.activity({
      type: "plan.version_created",
      patientId: plan.patientId,
      planId,
      payload: { number: plan.number, version: copy.version },
    });
    return copy;
  });
}

// ───────────────────────────────────────────────────────────── commercial life

async function setPlanStage(w: WriteCtx, plan: Plan, stage: PlanStage, extra: Partial<Plan> = {}) {
  await w.db
    .update(t.treatmentPlans)
    .set({ ...extra, stage, stageChangedAt: w.now() })
    .where(eq(t.treatmentPlans.id, plan.id));
  const payload = { number: plan.number, from: plan.stage, to: stage, reason: extra.lostReason ?? null };
  if (plan.stage !== stage)
    w.activity({ type: "plan.stage_changed", patientId: plan.patientId, planId: plan.id, payload });
  w.audit({
    action: "plan.stage_changed",
    entity: "plan",
    entityId: plan.id,
    patientId: plan.patientId,
    changes: payload,
  });
}

export const presentInput = z.object({
  presenterId: v.optionalUuid.default(null),
  objection: v.optionalEnum(PLAN_LOST_REASONS).default(null),
  decisionMakerPresent: v.checkbox.default(true),
  nextFollowupOn: v.optionalDay.default(null),
});

/** Gives the quote to the patient: freezes the version and starts the follow-up cadence. */
export async function presentPlan(ctx: Ctx, planId: string, input: z.input<typeof presentInput>) {
  authorize(ctx, "plans:commercial");
  const data = presentInput.parse(input);
  return write(ctx, async (w) => {
    const { plan, draft } = await draftOf(w, planId);
    const version = await loadVersion(w, draft);
    if (version.alternatives.some((a) => a.phases.every((p) => p.lines.length === 0)))
      throw new AppError("plan_empty");
    const presenterId = data.presenterId ?? plan.presenterId ?? w.actor.userId;
    await checkStaff(w, presenterId, "presenterId");
    await w.db
      .update(t.planVersions)
      .set({ status: "superseded" satisfies VersionStatus })
      .where(and(eq(t.planVersions.planId, planId), eq(t.planVersions.status, "presented")));
    await w.db
      .update(t.planVersions)
      .set({ status: "presented", presentedAt: w.now() })
      .where(eq(t.planVersions.id, draft.id));
    await cancelCadence(w, "quote_presented", { planId });
    const cadence = await startCadence(w, "quote_presented", { planId, patientId: plan.patientId });
    const followup = {
      presenterId,
      objection: data.objection,
      decisionMakerPresent: data.decisionMakerPresent,
      nextFollowupOn: data.nextFollowupOn ?? cadence[0]?.dueOn ?? null,
    };
    w.activity({
      type: "quote.presented",
      patientId: plan.patientId,
      planId,
      payload: { number: plan.number, version: draft.version, totalCents: plan.totalCents },
    });
    if (plan.acceptedAt) {
      // A change to a plan under way: the work goes on while the patient decides on the new version.
      await w.db.update(t.treatmentPlans).set(followup).where(eq(t.treatmentPlans.id, planId));
      w.audit({
        action: "plan.presented",
        entity: "plan",
        entityId: planId,
        patientId: plan.patientId,
        changes: { version: draft.version },
      });
      return;
    }
    await setPlanStage(w, plan, "presented", {
      ...followup,
      presentedAt: plan.presentedAt ?? w.now(),
      lostReason: null,
      lostNote: null,
      closedAt: null,
    });
  });
}

async function checkStaff(ctx: Ctx, userId: string | null, field: string) {
  if (!userId) return;
  const [user] = await ctx.db
    .select({ id: t.users.id })
    .from(t.users)
    .where(and(eq(t.users.id, userId), eq(t.users.clinicId, ctx.clinic.id), eq(t.users.isActive, true)));
  if (!user) throw new AppError("not_found", {}, field);
}

export const ACCEPTANCE_EVIDENCE = [
  "signature_on_paper",
  "checkbox_in_clinic",
  "email_reply",
  "deposit_paid",
] as const;
export const acceptInput = z.object({
  alternativeId: v.uuid,
  /** Accepted lines. Accepting only some of them is normal. */
  lineIds: v.list(v.uuid),
  evidence: z.enum(ACCEPTANCE_EVIDENCE, "required"),
  channel: z.enum(CHANNELS, "required"),
  signerName: v.text(120),
});

export async function acceptPlan(ctx: Ctx, planId: string, input: z.input<typeof acceptInput>) {
  authorize(ctx, "plans:commercial");
  const data = acceptInput.parse(input);
  return write(ctx, async (w) => {
    const plan = await findPlan(w, planId);
    const presented = (await versionsOf(w, planId)).find((row) => row.status === "presented");
    if (!presented) throw new AppError("plan_not_presented");
    const version = await loadVersion(w, presented);
    const alternative = version.alternatives.find((a) => a.id === data.alternativeId);
    if (!alternative) throw new AppError("not_found", {}, "alternativeId");
    const lines = alternative.phases.flatMap((p) => p.lines);
    const accepted = lines.filter((line) => data.lineIds.includes(line.id) || line.doneAt);
    if (accepted.length === 0 || data.lineIds.some((id) => !lines.some((line) => line.id === id)))
      throw new AppError("nothing_accepted", {}, "lineIds");
    const acceptedCents = accepted.reduce((s, line) => s + line.totalCents, 0);
    if (!alternative.isActive) {
      await w.db
        .update(t.planAlternatives)
        .set({ isActive: false })
        .where(eq(t.planAlternatives.versionId, version.id));
      await w.db
        .update(t.planAlternatives)
        .set({ isActive: true })
        .where(eq(t.planAlternatives.id, alternative.id));
    }
    const acceptedIds = accepted.map((line) => line.id);
    await w.db
      .update(t.planLines)
      .set({ decision: "declined" })
      .where(
        inArray(
          t.planLines.id,
          lines.map((line) => line.id),
        ),
      );
    await w.db.update(t.planLines).set({ decision: "accepted" }).where(inArray(t.planLines.id, acceptedIds));
    await w.db.update(t.planVersions).set({ status: "accepted" }).where(eq(t.planVersions.id, version.id));
    const { lineIds: _lines, ...evidence } = data;
    await w.db.insert(t.planAcceptances).values({
      ...evidence,
      clinicId: w.clinic.id,
      planId,
      versionId: version.id,
      acceptedCents,
      isPartial: accepted.length < lines.length,
      acceptedAt: w.now(),
      recordedBy: w.actor.userId!,
    });
    await cancelCadence(w, "quote_presented", { planId });
    w.activity({
      type: "quote.accepted",
      patientId: plan.patientId,
      planId,
      payload: {
        number: plan.number,
        version: version.version,
        acceptedCents,
        partial: accepted.length < lines.length,
      },
    });
    const money = { acceptedCents, totalCents: alternative.totals.patientCents, nextFollowupOn: null };
    if (ACCEPTED_STAGES.includes(plan.stage)) {
      await w.db.update(t.treatmentPlans).set(money).where(eq(t.treatmentPlans.id, planId));
      w.audit({
        action: "plan.accepted",
        entity: "plan",
        entityId: planId,
        patientId: plan.patientId,
        changes: { version: version.version, acceptedCents, evidence: data.evidence },
      });
      return;
    }
    w.audit({
      action: "plan.accepted",
      entity: "plan",
      entityId: planId,
      patientId: plan.patientId,
      changes: { version: version.version, acceptedCents, evidence: data.evidence },
    });
    await setPlanStage(w, plan, "accepted", {
      ...money,
      acceptedAt: w.now(),
      lostReason: null,
      lostNote: null,
      closedAt: null,
    });
  });
}

export const movePlanInput = z.object({
  stage: z.enum([
    "negotiation",
    "financing_pending",
    "accepted",
    "in_treatment",
    "finished",
    "rejected",
    "expired",
  ]),
  lostReason: v.optionalEnum(PLAN_LOST_REASONS).default(null),
  lostNote: v.optionalText(500).default(null),
  nextFollowupOn: v.optionalDay.default(null),
});

/** Moves that a person may make directly. Presenting and accepting have their own functions. */
const MOVES: Partial<Record<PlanStage, readonly PlanStage[]>> = {
  presented: ["negotiation", "rejected", "expired"],
  negotiation: ["rejected", "expired"],
  accepted: ["financing_pending", "in_treatment", "rejected"],
  financing_pending: ["accepted", "in_treatment", "rejected"],
  in_treatment: ["finished"],
  rejected: ["negotiation"],
  expired: ["negotiation"],
};
export const allowedMoves = (stage: PlanStage): readonly PlanStage[] => MOVES[stage] ?? [];

export async function movePlan(ctx: Ctx | WriteCtx, planId: string, input: z.input<typeof movePlanInput>) {
  authorize(ctx, "plans:commercial");
  const data = movePlanInput.parse(input);
  return write(ctx, async (w) => {
    const plan = await findPlan(w, planId);
    if (plan.stage === data.stage) return;
    if (!allowedMoves(plan.stage).includes(data.stage)) throw new AppError("move_not_allowed");
    const now = w.now();
    switch (data.stage) {
      case "negotiation":
        return setPlanStage(w, plan, "negotiation", {
          nextFollowupOn: data.nextFollowupOn ?? plan.nextFollowupOn,
          lostReason: null,
          lostNote: null,
          closedAt: null,
        });
      case "rejected":
        if (!data.lostReason) throw new AppError("reason_required", {}, "lostReason");
        await cancelCadence(w, "quote_presented", { planId });
        return setPlanStage(w, plan, "rejected", {
          lostReason: data.lostReason,
          lostNote: data.lostNote,
          nextFollowupOn: null,
          closedAt: now,
        });
      case "expired": {
        const current = (await versionsOf(w, planId)).find((row) => row.status === "presented");
        if (current?.validUntil && current.validUntil >= today(w.clinic.timezone, now))
          throw new AppError("quote_still_valid", { date: current.validUntil });
        await cancelCadence(w, "quote_presented", { planId });
        return setPlanStage(w, plan, "expired", { nextFollowupOn: null, closedAt: now });
      }
      case "in_treatment":
        return setPlanStage(w, plan, "in_treatment", { startedAt: plan.startedAt ?? now });
      case "finished": {
        const pending = (await acceptedLines(w, planId)).filter((line) => !line.doneAt).length;
        if (pending > 0) throw new AppError("plan_lines_pending", { count: pending });
        return setPlanStage(w, plan, "finished", { finishedAt: now, closedAt: now });
      }
      default:
        return setPlanStage(w, plan, data.stage);
    }
  });
}

export async function setFollowup(ctx: Ctx, planId: string, date: unknown) {
  authorize(ctx, "plans:commercial");
  const nextFollowupOn = v.optionalDay.parse(date);
  return write(ctx, async (w) => {
    const plan = await findPlan(w, planId);
    if (plan.stage !== "presented" && plan.stage !== "negotiation") throw new AppError("move_not_allowed");
    await w.db.update(t.treatmentPlans).set({ nextFollowupOn }).where(eq(t.treatmentPlans.id, planId));
    w.audit({
      action: "plan.followup_set",
      entity: "plan",
      entityId: planId,
      patientId: plan.patientId,
      changes: { nextFollowupOn: { from: plan.nextFollowupOn, to: nextFollowupOn } },
    });
  });
}

async function acceptedLines(w: WriteCtx, planId: string) {
  const version = (await versionsOf(w, planId)).find((row) => row.status === "accepted");
  if (!version) return [];
  const active = (await loadVersion(w, version)).alternatives.find((a) => a.isActive);
  return active?.phases.flatMap((p) => p.lines).filter((line) => line.decision === "accepted") ?? [];
}

/** Marks an accepted line as carried out. The first one starts the treatment. */
export async function setLineDone(ctx: Ctx, planId: string, lineId: string, done: boolean) {
  authorize(ctx, "plans:progress");
  return write(ctx, async (w) => {
    const plan = await findPlan(w, planId);
    if (plan.stage === "finished") throw new AppError("plan_locked");
    const line = (await acceptedLines(w, planId)).find((row) => row.id === lineId);
    if (!line) throw new AppError("not_found");
    if (Boolean(line.doneAt) === done) return;
    const progress = done ? { doneAt: w.now(), doneBy: w.actor.userId } : { doneAt: null, doneBy: null };
    await w.db.update(t.planLines).set(progress).where(eq(t.planLines.id, lineId));
    // A version still in draft or presented carries a copy of this line: it must not lose the work when accepted.
    const waiting = w.db
      .select({ id: t.planPhases.id })
      .from(t.planPhases)
      .innerJoin(t.planAlternatives, eq(t.planAlternatives.id, t.planPhases.alternativeId))
      .innerJoin(t.planVersions, eq(t.planVersions.id, t.planAlternatives.versionId))
      .where(
        and(
          eq(t.planVersions.clinicId, w.clinic.id),
          eq(t.planVersions.planId, planId),
          inArray(t.planVersions.status, ["draft", "presented"]),
        ),
      );
    await w.db
      .update(t.planLines)
      .set(progress)
      .where(
        and(
          eq(t.planLines.clinicId, w.clinic.id),
          eq(t.planLines.originLineId, line.originLineId ?? line.id),
          inArray(t.planLines.phaseId, waiting),
        ),
      );
    w.audit({
      action: done ? "plan.line_done" : "plan.line_reopened",
      entity: "plan",
      entityId: planId,
      patientId: plan.patientId,
      changes: { code: line.code, tooth: line.tooth },
    });
    if (!done) return;
    w.activity({
      type: "treatment.line_done",
      patientId: plan.patientId,
      planId,
      payload: {
        number: plan.number,
        code: line.code,
        tooth: line.tooth,
        nameEn: line.nameEn,
        nameEs: line.nameEs,
      },
    });
    await startTreatment(w, plan);
    const procedure = await findProcedure(w, line.procedureId);
    if (procedure.recallType && procedure.recallMonths) {
      const day = today(w.clinic.timezone, w.now());
      // The patient's own interval wins over the catalogue default.
      const [existing] = await w.db
        .select({ intervalMonths: t.recallSchedules.intervalMonths })
        .from(t.recallSchedules)
        .where(
          and(
            eq(t.recallSchedules.clinicId, w.clinic.id),
            eq(t.recallSchedules.patientId, plan.patientId),
            eq(t.recallSchedules.type, procedure.recallType),
          ),
        );
      const months = existing?.intervalMonths ?? procedure.recallMonths;
      const recall = {
        intervalMonths: months,
        dueOn: addMonths(day, months),
        lastVisitOn: day,
        isActive: true,
      };
      await w.db
        .insert(t.recallSchedules)
        .values({ ...recall, clinicId: w.clinic.id, patientId: plan.patientId, type: procedure.recallType })
        .onConflictDoUpdate({
          target: [t.recallSchedules.patientId, t.recallSchedules.type],
          set: { dueOn: recall.dueOn, lastVisitOn: day, isActive: true },
        });
    }
  });
}

/** Called when the first line is done or the first treatment appointment is attended. */
export async function startTreatment(w: WriteCtx, plan: Plan) {
  if (plan.stage === "accepted" || plan.stage === "financing_pending")
    await setPlanStage(w, plan, "in_treatment", { startedAt: plan.startedAt ?? w.now() });
}

// ───────────────────────────────────────────────────────────── money

const scheduleInput = z.object({
  items: z
    .array(
      z.object({
        label: v.text(80),
        amount: v.positiveCents,
        dueOn: v.day,
        phaseId: v.optionalUuid.default(null),
      }),
    )
    .max(36, "too_long"),
});

/** Replaces the payment schedule. Its sum must equal the accepted amount. */
export async function saveSchedule(ctx: Ctx, planId: string, input: z.input<typeof scheduleInput>) {
  authorize(ctx, "plans:commercial");
  const { items } = scheduleInput.parse(input);
  return write(ctx, async (w) => {
    const plan = await findPlan(w, planId);
    if (plan.acceptedCents === null) throw new AppError("plan_not_presented");
    const scheduled = items.reduce((s, item) => s + item.amount, 0);
    if (items.length > 0 && scheduled !== plan.acceptedCents)
      throw new AppError("schedule_mismatch", { scheduled, accepted: plan.acceptedCents });
    await w.db.delete(t.paymentScheduleItems).where(eq(t.paymentScheduleItems.planId, planId));
    if (items.length > 0)
      await w.db.insert(t.paymentScheduleItems).values(
        items.map(({ amount, ...item }) => ({
          ...item,
          amountCents: amount,
          clinicId: w.clinic.id,
          planId,
        })),
      );
    w.audit({
      action: "plan.schedule_saved",
      entity: "plan",
      entityId: planId,
      patientId: plan.patientId,
      changes: { items: items.length, totalCents: scheduled },
    });
  });
}

/** Default schedule: one payment per phase, a month apart, so money follows the work. */
export async function schedulePerPhase(ctx: Ctx, planId: string) {
  authorize(ctx, "plans:commercial");
  const plan = await findPlan(ctx, planId);
  // The version in force, not the newest: a draft of a new version has its lines back to pending.
  const accepted = (await versionsOf(ctx, planId)).find((row) => row.status === "accepted");
  if (plan.acceptedCents === null || !accepted) throw new AppError("plan_not_presented");
  const version = await loadVersion(ctx, accepted);
  const start = today(ctx.clinic.timezone, ctx.now());
  const phases = version.alternatives.find((a) => a.isActive)?.phases ?? [];
  const items = phases
    .map((phase) => ({
      phase,
      amount: phase.lines.filter((l) => l.decision === "accepted").reduce((s, l) => s + l.totalCents, 0),
    }))
    .filter(({ amount }) => amount > 0)
    .map(({ phase, amount }, index) => ({
      label: phase.name,
      amount,
      dueOn: addMonths(start, index),
      phaseId: phase.id,
    }));
  // saveSchedule takes an empty list as "clear the schedule"; here it would report success for nothing.
  if (items.length === 0)
    throw new AppError("schedule_mismatch", { scheduled: 0, accepted: plan.acceptedCents });
  await saveSchedule(ctx, planId, { items });
}

const paymentInput = z.object({
  method: z.enum(PAYMENT_METHODS, "required"),
  amount: v.positiveCents,
  receivedOn: v.day,
  note: v.optionalText(200).default(null),
});

export async function recordPayment(ctx: Ctx, planId: string, input: z.input<typeof paymentInput>) {
  authorize(ctx, "payments:write");
  const { amount, ...data } = paymentInput.parse(input);
  return write(ctx, async (w) => {
    const plan = await findPlan(w, planId);
    // Lock the plan so two simultaneous cash payments are both counted against the limit.
    await w.db.execute(sql`select 1 from treatment_plans where id = ${planId} for update`);
    if (data.receivedOn > today(w.clinic.timezone, w.now())) throw new AppError("invalid", {}, "receivedOn");
    if (data.method === "cash") {
      const [cash] = await w.db
        .select({ cents: sum(t.payments.amountCents).mapWith(Number) })
        .from(t.payments)
        .where(
          and(eq(t.payments.planId, planId), eq(t.payments.method, "cash"), isNull(t.payments.cancelledAt)),
        );
      if ((cash?.cents ?? 0) + amount >= CASH_LIMIT_CENTS) throw new AppError("cash_limit", {}, "amount");
    }
    const [payment] = await w.db
      .insert(t.payments)
      .values({
        ...data,
        amountCents: amount,
        clinicId: w.clinic.id,
        planId,
        patientId: plan.patientId,
        recordedBy: w.actor.userId!,
      })
      .returning();
    w.audit({
      action: "payment.recorded",
      entity: "payment",
      entityId: payment?.id,
      patientId: plan.patientId,
      changes: { method: data.method, amountCents: amount },
    });
    w.activity({
      type: "payment.recorded",
      patientId: plan.patientId,
      planId,
      payload: { number: plan.number, method: data.method, amountCents: amount },
    });
  });
}

export const cancelPaymentInput = z.object({ reason: v.text(500) });

/** A payment recorded by mistake stays on record, cancelled, and stops counting as paid. It cannot be undone. */
export async function cancelPayment(ctx: Ctx, paymentId: string, input: z.input<typeof cancelPaymentInput>) {
  authorize(ctx, "payments:write");
  const { reason } = cancelPaymentInput.parse(input);
  return write(ctx, async (w) => {
    const [found] = z.uuid().safeParse(paymentId).success
      ? await w.db
          .select()
          .from(t.payments)
          .where(and(eq(t.payments.id, paymentId), eq(t.payments.clinicId, w.clinic.id)))
      : [];
    if (!found?.planId) throw new AppError("not_found");
    const plan = await findPlan(w, found.planId);
    // Lock the plan like recordPayment, so a cancel and the cash limit see the same payments.
    await w.db.execute(sql`select 1 from treatment_plans where id = ${plan.id} for update`);
    const [payment] = await w.db
      .update(t.payments)
      .set({ cancelledAt: w.now(), cancelledBy: w.actor.userId!, cancelReason: reason })
      .where(and(eq(t.payments.id, found.id), isNull(t.payments.cancelledAt)))
      .returning();
    if (!payment) throw new AppError("payment_cancelled");
    w.audit({
      action: "payment.cancelled",
      entity: "payment",
      entityId: payment.id,
      patientId: payment.patientId,
      changes: { amountCents: payment.amountCents, method: payment.method, reason },
    });
    w.activity({
      type: "payment.cancelled",
      patientId: payment.patientId,
      planId: plan.id,
      payload: { number: plan.number, method: payment.method, amountCents: payment.amountCents, reason },
    });
  });
}

const financingInput = z.object({
  lender: v.text(80),
  contractNumber: v.optionalText(60).default(null),
  amount: v.positiveCents,
  termMonths: v.integer(1, 120),
  linkedCredit: v.checkbox.default(true),
  clinicFee: v.percentBps.default(0),
});

export async function addFinancing(ctx: Ctx, planId: string, input: z.input<typeof financingInput>) {
  authorize(ctx, "plans:commercial");
  const { amount, clinicFee, ...data } = financingInput.parse(input);
  return write(ctx, async (w) => {
    const plan = await findPlan(w, planId);
    const [row] = await w.db
      .insert(t.financingContracts)
      .values({ ...data, amountCents: amount, clinicFeeBps: clinicFee, clinicId: w.clinic.id, planId })
      .returning();
    w.audit({
      action: "financing.requested",
      entity: "financing",
      entityId: row?.id,
      patientId: plan.patientId,
      changes: { lender: data.lender, amountCents: amount, termMonths: data.termMonths },
    });
    w.activity({
      type: "financing.requested",
      patientId: plan.patientId,
      planId,
      payload: { number: plan.number, lender: data.lender, amountCents: amount },
    });
    if (plan.stage === "accepted") await setPlanStage(w, plan, "financing_pending");
  });
}

export async function setFinancingStatus(ctx: Ctx, planId: string, financingId: string, status: unknown) {
  authorize(ctx, "plans:commercial");
  const next = z.enum(FINANCING_STATUSES).parse(status);
  return write(ctx, async (w) => {
    const plan = await findPlan(w, planId);
    const [row] = await w.db
      .update(t.financingContracts)
      .set({ status: next })
      .where(
        and(eq(t.financingContracts.id, v.uuid.parse(financingId)), eq(t.financingContracts.planId, planId)),
      )
      .returning();
    if (!row) throw new AppError("not_found");
    w.audit({
      action: "financing.status_changed",
      entity: "financing",
      entityId: row.id,
      patientId: plan.patientId,
      changes: { status: next },
    });
    w.activity({
      type: "financing.status_changed",
      patientId: plan.patientId,
      planId,
      payload: { number: plan.number, status: next, lender: row.lender },
    });
    if (next === "approved" && plan.stage === "financing_pending") await setPlanStage(w, plan, "accepted");
  });
}
