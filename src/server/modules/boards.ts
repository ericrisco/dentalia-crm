import { and, asc, count, desc, eq, gte, inArray, lt, or, type SQL, sql, sum } from "drizzle-orm";
import { z } from "zod";
import {
  LEAD_SOURCES,
  LEAD_STAGES,
  type LeadStage,
  PLAN_STAGES,
  type PlanStage,
  VALUE_BANDS,
  type ValueBand,
} from "@/lib/domain";
import { BAND_LIMITS } from "@/lib/money";
import { authorize, type Ctx } from "@/server/context";
import { t } from "@/server/db";
import { leadWhere } from "./leads";
import { ownPlan } from "./scope";

/** Cards loaded per column. The header still shows the real count and amount. */
export const COLUMN_LIMIT = 30;
/** Closed columns show the last month only, otherwise they would grow for ever. */
const CLOSED_WINDOW_MS = 30 * 86_400_000;
/** A quote waits for an answer too long once it was presented more than this many days ago. */
export const QUOTE_WAIT_DAYS = 7;

export const boardFilters = z.object({
  owner: z.uuid().optional().catch(undefined),
  dentist: z.uuid().optional().catch(undefined),
  source: z.enum(LEAD_SOURCES).optional().catch(undefined),
  band: z.enum(VALUE_BANDS).optional().catch(undefined),
  waiting: z.literal("1").optional().catch(undefined),
});
export type BoardFilters = z.infer<typeof boardFilters>;

export async function leadBoard(ctx: Ctx, filters: BoardFilters) {
  authorize(ctx, "leads:read");
  const recent = gte(t.leads.stageChangedAt, new Date(ctx.now().getTime() - CLOSED_WINDOW_MS));
  const where = and(
    leadWhere(ctx, { q: "", owner: filters.owner, source: filters.source }),
    or(sql`${t.leads.stage} not in ('converted', 'lost')`, recent),
  );
  const ranked = ctx.db
    .select({
      id: t.leads.id,
      rank: sql<number>`row_number() over (partition by ${t.leads.stage} order by ${t.leads.stageChangedAt} desc)`.as(
        "rank",
      ),
    })
    .from(t.leads)
    .where(where)
    .as("ranked");
  const [cards, totals] = await Promise.all([
    ctx.db
      .select({ lead: t.leads, owner: t.users.name })
      .from(t.leads)
      .innerJoin(ranked, eq(ranked.id, t.leads.id))
      .leftJoin(t.users, eq(t.users.id, t.leads.ownerId))
      .where(sql`${ranked.rank} <= ${COLUMN_LIMIT}`)
      .orderBy(desc(t.leads.stageChangedAt)),
    ctx.db.select({ stage: t.leads.stage, n: count() }).from(t.leads).where(where).groupBy(t.leads.stage),
  ]);
  return LEAD_STAGES.map((stage: LeadStage) => ({
    stage,
    count: totals.find((row) => row.stage === stage)?.n ?? 0,
    cards: cards.filter((card) => card.lead.stage === stage),
  }));
}
export type LeadColumn = Awaited<ReturnType<typeof leadBoard>>[number];

function bandCondition(band: ValueBand | undefined): SQL | undefined {
  if (!band) return undefined;
  const index = VALUE_BANDS.indexOf(band);
  const from = BAND_LIMITS[index - 1] ?? 0;
  const to = BAND_LIMITS[index];
  return and(
    sql`${t.treatmentPlans.totalCents} >= ${from}`,
    to === undefined ? undefined : sql`${t.treatmentPlans.totalCents} < ${to}`,
  );
}

/** The plans a board filter keeps. The board and the count of waiting quotes share it, so they agree. */
function planWhere(ctx: Ctx, filters: BoardFilters) {
  const recent = gte(t.treatmentPlans.stageChangedAt, new Date(ctx.now().getTime() - CLOSED_WINDOW_MS));
  return and(
    eq(t.treatmentPlans.clinicId, ctx.clinic.id),
    ownPlan(ctx),
    filters.owner ? eq(t.treatmentPlans.presenterId, filters.owner) : undefined,
    filters.dentist ? eq(t.treatmentPlans.dentistId, filters.dentist) : undefined,
    filters.source
      ? sql`exists (select 1 from patients p where p.id = ${t.treatmentPlans.patientId} and p.source = ${filters.source})`
      : undefined,
    bandCondition(filters.band),
    filters.waiting
      ? and(
          inArray(t.treatmentPlans.stage, ["presented", "negotiation"]),
          lt(t.treatmentPlans.presentedAt, new Date(ctx.now().getTime() - QUOTE_WAIT_DAYS * 86_400_000)),
        )
      : undefined,
    or(sql`${t.treatmentPlans.stage} not in ('finished', 'rejected', 'expired')`, recent),
  );
}

export async function planBoard(ctx: Ctx, filters: BoardFilters) {
  authorize(ctx, "plans:read");
  authorize(ctx, "money:read");
  const where = planWhere(ctx, filters);
  const ranked = ctx.db
    .select({
      id: t.treatmentPlans.id,
      rank: sql<number>`row_number() over (partition by ${t.treatmentPlans.stage} order by ${t.treatmentPlans.nextFollowupOn} asc nulls last, ${t.treatmentPlans.stageChangedAt} desc)`.as(
        "rank",
      ),
    })
    .from(t.treatmentPlans)
    .where(where)
    .as("ranked");
  const [cards, totals] = await Promise.all([
    ctx.db
      .select({
        plan: t.treatmentPlans,
        patient: { id: t.patients.id, firstName: t.patients.firstName, lastName: t.patients.lastName },
        owner: t.users.name,
      })
      .from(t.treatmentPlans)
      .innerJoin(ranked, eq(ranked.id, t.treatmentPlans.id))
      .innerJoin(t.patients, eq(t.patients.id, t.treatmentPlans.patientId))
      .leftJoin(t.users, eq(t.users.id, t.treatmentPlans.presenterId))
      .where(sql`${ranked.rank} <= ${COLUMN_LIMIT}`)
      .orderBy(sql`${t.treatmentPlans.nextFollowupOn} asc nulls last`, desc(t.treatmentPlans.stageChangedAt)),
    ctx.db
      .select({
        stage: t.treatmentPlans.stage,
        n: count(),
        // After a partial acceptance the plan is worth what the patient said yes to, as on its card.
        cents: sum(sql`coalesce(${t.treatmentPlans.acceptedCents}, ${t.treatmentPlans.totalCents})`).mapWith(
          Number,
        ),
      })
      .from(t.treatmentPlans)
      .where(where)
      .groupBy(t.treatmentPlans.stage),
  ]);
  return PLAN_STAGES.map((stage: PlanStage) => {
    const total = totals.find((row) => row.stage === stage);
    return {
      stage,
      count: total?.n ?? 0,
      cents: total?.cents ?? 0,
      cards: cards.filter((card) => card.plan.stage === stage),
    };
  });
}
export type PlanColumn = Awaited<ReturnType<typeof planBoard>>[number];

/** Quotes presented more than QUOTE_WAIT_DAYS ago with no answer yet: the rows of the board filtered by `waiting`. */
export async function quotesWaitingCount(ctx: Ctx) {
  authorize(ctx, "plans:read");
  authorize(ctx, "money:read");
  const [row] = await ctx.db
    .select({ n: count() })
    .from(t.treatmentPlans)
    .where(planWhere(ctx, { waiting: "1" }));
  return row?.n ?? 0;
}

/** Presented quotes whose follow-up is due or was never set, the most valuable first. */
export async function quotesToFollowUp(ctx: Ctx, day: string, limit = 6) {
  authorize(ctx, "plans:read");
  authorize(ctx, "money:read");
  const rows = await ctx.db
    .select({
      plan: t.treatmentPlans,
      patient: { firstName: t.patients.firstName, lastName: t.patients.lastName, phone: t.patients.phone },
      total: sql<number>`count(*) over ()`.mapWith(Number),
      cents: sql<number>`sum(${t.treatmentPlans.totalCents}) over ()`.mapWith(Number),
    })
    .from(t.treatmentPlans)
    .innerJoin(t.patients, eq(t.patients.id, t.treatmentPlans.patientId))
    .where(
      and(
        eq(t.treatmentPlans.clinicId, ctx.clinic.id),
        ownPlan(ctx),
        inArray(t.treatmentPlans.stage, ["presented", "negotiation"]),
        or(
          sql`${t.treatmentPlans.nextFollowupOn} is null`,
          sql`${t.treatmentPlans.nextFollowupOn} <= ${day}`,
        ),
      ),
    )
    .orderBy(desc(t.treatmentPlans.totalCents), asc(t.treatmentPlans.number))
    .limit(limit);
  return { rows, total: rows[0]?.total ?? 0, cents: rows[0]?.cents ?? 0 };
}
