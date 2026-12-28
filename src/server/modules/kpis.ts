import { sql } from "drizzle-orm";
import { z } from "zod";
import {
  type LeadSource,
  type PlanLostReason,
  type PlanStage,
  VALUE_BANDS,
  type ValueBand,
} from "@/lib/domain";
import { BAND_LIMITS } from "@/lib/money";
import { addDays, addMonths, daysBetween, isDay, rangeOf, startOfMonth, today } from "@/lib/time";
import { authorize, type Ctx, write } from "@/server/context";
import { t } from "@/server/db";
import { AppError } from "@/server/errors";
import * as v from "@/server/validation";

/*
 * Every figure here is defined in docs/kpis.md with its formula. Change both together.
 * Periods are clinic calendar days, both ends included.
 */
export interface Period {
  from: string;
  to: string;
}

export const PERIOD_PRESETS = ["month", "last_month", "quarter", "year"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export function presetPeriod(preset: PeriodPreset, day: string): Period {
  const month = startOfMonth(day);
  switch (preset) {
    case "month":
      return { from: month, to: day };
    case "last_month":
      return { from: addMonths(month, -1), to: addDays(month, -1) };
    case "quarter":
      return { from: addDays(day, -89), to: day };
    case "year":
      return { from: addDays(day, -364), to: day };
  }
}

export function parsePeriod(params: { period?: string; from?: string; to?: string }, day: string) {
  if (
    isDay(params.from) &&
    isDay(params.to) &&
    params.from <= params.to &&
    daysBetween(params.from, params.to) <= 1100
  ) {
    return { preset: null, period: { from: params.from, to: params.to } };
  }
  const preset = PERIOD_PRESETS.find((p) => p === params.period) ?? "quarter";
  return { preset, period: presetPeriod(preset, day) };
}

/** The period of the same length that ends the day before this one starts. */
export function previousPeriod({ from, to }: Period): Period {
  const length = daysBetween(from, to) + 1;
  return { from: addDays(from, -length), to: addDays(from, -1) };
}

const n = (value: unknown) => (value === null || value === undefined ? null : Number(value));
const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole);

interface HeadlineRow extends Record<string, unknown> {
  new_leads: string;
  answered_leads: string;
  median_response_minutes: string | null;
  new_patients: string;
  first_visits_attended: string;
  first_visits_missed: string;
  presented: string;
  presented_accepted: string;
  presented_cents: string;
  presented_accepted_cents: string;
  accepted: string;
  accepted_started: string;
  produced_cents: string;
  collected_cents: string;
  appointments_kept: string;
  appointments_missed: string;
}

export async function headline(ctx: Ctx, period: Period) {
  authorize(ctx, "kpis:read");
  const { start, end } = rangeOf(period.from, period.to, ctx.clinic.timezone);
  const clinic = ctx.clinic.id;
  const { rows } = await ctx.db.execute<HeadlineRow>(sql`
    with l as (select * from leads where clinic_id = ${clinic} and created_at >= ${start} and created_at < ${end}),
    a as (select * from appointments where clinic_id = ${clinic} and starts_at >= ${start} and starts_at < ${end}),
    fv as (select * from a where type in ('first_visit_free', 'first_visit_paid')),
    p as (select * from treatment_plans where clinic_id = ${clinic} and presented_at >= ${start} and presented_at < ${end}),
    ac as (select * from treatment_plans where clinic_id = ${clinic} and accepted_at >= ${start} and accepted_at < ${end})
    select
      (select count(*) from l) as new_leads,
      (select count(*) from l where first_response_at is not null) as answered_leads,
      (select percentile_cont(0.5) within group (order by extract(epoch from first_response_at - created_at) / 60)
         from l where first_response_at is not null) as median_response_minutes,
      (select count(distinct coalesce(patient_id, lead_id)) from fv where status = 'attended') as new_patients,
      (select count(*) from fv where status = 'attended') as first_visits_attended,
      (select count(*) from fv where status in ('no_show', 'late_cancelled')) as first_visits_missed,
      (select count(*) from p) as presented,
      (select count(*) from p where accepted_at is not null) as presented_accepted,
      (select coalesce(sum(total_cents), 0) from p) as presented_cents,
      (select coalesce(sum(accepted_cents), 0) from p where accepted_at is not null) as presented_accepted_cents,
      (select count(*) from ac) as accepted,
      (select count(*) from ac where started_at is not null) as accepted_started,
      (select coalesce(sum(pl.total_cents), 0) from plan_lines pl
         join plan_phases ph on ph.id = pl.phase_id
         join plan_alternatives al on al.id = ph.alternative_id and al.is_active
         join plan_versions ve on ve.id = al.version_id and ve.status = 'accepted'
         where pl.clinic_id = ${clinic} and pl.done_at >= ${start} and pl.done_at < ${end}
           and ve.version = (select max(x.version) from plan_versions x where x.plan_id = ve.plan_id and x.status = 'accepted')) as produced_cents,
      (select coalesce(sum(amount_cents), 0) from payments
         where clinic_id = ${clinic} and received_on between ${period.from} and ${period.to}
           and cancelled_at is null) as collected_cents,
      (select count(*) from a where status = 'attended') as appointments_kept,
      (select count(*) from a where status = 'no_show') as appointments_missed`);
  const row = rows[0]!;
  const attended = Number(row.first_visits_attended);
  const missed = Number(row.first_visits_missed);
  const presented = Number(row.presented);
  const presentedCents = Number(row.presented_cents);
  const accepted = Number(row.accepted);
  const kept = Number(row.appointments_kept);
  const noShows = Number(row.appointments_missed);
  return {
    newLeads: Number(row.new_leads),
    answeredLeads: Number(row.answered_leads),
    medianResponseMinutes: n(row.median_response_minutes),
    newPatients: Number(row.new_patients),
    firstVisits: { attended, missed },
    showRate: ratio(attended, attended + missed),
    presented,
    presentedCents,
    acceptedOfPresented: Number(row.presented_accepted),
    acceptedOfPresentedCents: Number(row.presented_accepted_cents),
    acceptanceRate: ratio(Number(row.presented_accepted), presented),
    acceptanceValueRate: ratio(Number(row.presented_accepted_cents), presentedCents),
    accepted,
    started: Number(row.accepted_started),
    startedRate: ratio(Number(row.accepted_started), accepted),
    producedCents: Number(row.produced_cents),
    collectedCents: Number(row.collected_cents),
    noShows,
    noShowRate: ratio(noShows, kept + noShows),
  };
}
export type Headline = Awaited<ReturnType<typeof headline>>;

/** Share of active recall schedules that are not overdue today. A snapshot, not a period figure. */
export async function recallCompliance(ctx: Ctx) {
  authorize(ctx, "kpis:read");
  const day = today(ctx.clinic.timezone, ctx.now());
  const { rows } = await ctx.db.execute<{ total: string; current: string }>(sql`
    select count(*) as total, count(*) filter (where r.due_on >= ${day}) as current
    from recall_schedules r join patients p on p.id = r.patient_id
    where r.clinic_id = ${ctx.clinic.id} and r.is_active and p.status <> 'archived'`);
  const total = Number(rows[0]?.total ?? 0);
  const current = Number(rows[0]?.current ?? 0);
  return { total, current, rate: ratio(current, total) };
}

/** The value bands as SQL rows, as in valueBand(): the lower limit is included and the last band has no upper one. */
function bandValues() {
  return sql.join(
    VALUE_BANDS.map((band, index) => {
      const high = BAND_LIMITS[index] ?? null;
      return sql`(${band}, ${BAND_LIMITS[index - 1] ?? 0}::int, ${high}::int)`;
    }),
    sql`, `,
  );
}

/** Case acceptance split by the size of the quote. */
export async function acceptanceByBand(ctx: Ctx, period: Period) {
  authorize(ctx, "kpis:read");
  const { start, end } = rangeOf(period.from, period.to, ctx.clinic.timezone);
  const { rows } = await ctx.db.execute<{
    band: ValueBand;
    presented: string;
    accepted: string;
    cents: string;
    accepted_cents: string;
  }>(sql`
    with bands (band, low, high) as (values ${bandValues()})
    select b.band, count(p.id) as presented, count(p.accepted_at) as accepted,
      coalesce(sum(p.total_cents), 0) as cents,
      coalesce(sum(p.accepted_cents) filter (where p.accepted_at is not null), 0) as accepted_cents
    from bands b left join treatment_plans p
      on p.clinic_id = ${ctx.clinic.id} and p.presented_at >= ${start} and p.presented_at < ${end}
      and p.total_cents >= b.low and (b.high is null or p.total_cents < b.high)
    group by b.band, b.low order by b.low`);
  return rows.map((row) => ({
    band: row.band,
    presented: Number(row.presented),
    accepted: Number(row.accepted),
    cents: Number(row.cents),
    acceptedCents: Number(row.accepted_cents),
    rate: ratio(Number(row.accepted), Number(row.presented)),
  }));
}

/** From lead to accepted euros, by the source the lead came from. */
export async function bySource(ctx: Ctx, period: Period) {
  authorize(ctx, "kpis:read");
  const { start, end } = rangeOf(period.from, period.to, ctx.clinic.timezone);
  // A visit booked from the patient's record after conversion has no lead_id; follow the lead to its patient.
  const ofLead = sql`a.clinic_id = l.clinic_id and (a.lead_id = l.id or (l.patient_id is not null and a.patient_id = l.patient_id and a.booked_at >= l.created_at))`;
  const { rows } = await ctx.db.execute<{
    source: LeadSource;
    leads: string;
    visits: string;
    patients: string;
    accepted_cents: string;
    spend_cents: string | null;
  }>(sql`
    with l as (select * from leads where clinic_id = ${ctx.clinic.id} and created_at >= ${start} and created_at < ${end}),
    spend as (
      select source, sum(amount_cents) as cents from marketing_spend
      where clinic_id = ${ctx.clinic.id} and month >= date_trunc('month', ${period.from}::date) and month <= ${period.to}::date
      group by source
    )
    select coalesce(x.source, s.source) as source, coalesce(x.leads, 0) as leads, coalesce(x.visits, 0) as visits,
      coalesce(x.patients, 0) as patients, coalesce(x.accepted_cents, 0) as accepted_cents, s.cents as spend_cents
    from (
      select l.source, count(*) as leads,
        count(*) filter (where exists (select 1 from appointments a where ${ofLead} and a.type like 'first_visit%')) as visits,
        count(*) filter (where exists (select 1 from appointments a where ${ofLead} and a.type like 'first_visit%' and a.status = 'attended')) as patients,
        sum((select coalesce(sum(p.accepted_cents), 0) from treatment_plans p where p.lead_id = l.id and p.accepted_at is not null)) as accepted_cents
      from l group by l.source
    ) x full join spend s on s.source = x.source
    order by leads desc, source`);
  return rows.map((row) => {
    const patients = Number(row.patients);
    const spend = n(row.spend_cents);
    return {
      source: row.source,
      leads: Number(row.leads),
      visits: Number(row.visits),
      patients,
      acceptedCents: Number(row.accepted_cents),
      spendCents: spend,
      /** Cost of each lead that became an attended first visit. */
      cacCents: spend !== null && patients > 0 ? Math.round(spend / patients) : null,
    };
  });
}

export async function byPerson(ctx: Ctx, period: Period, role: "dentist" | "presenter") {
  authorize(ctx, "kpis:read");
  const { start, end } = rangeOf(period.from, period.to, ctx.clinic.timezone);
  const column = sql.raw(role === "dentist" ? "dentist_id" : "presenter_id");
  const { rows } = await ctx.db.execute<{
    id: string;
    name: string;
    presented: string;
    accepted: string;
    cents: string;
    accepted_cents: string;
  }>(sql`
    select u.id, u.name, count(*) as presented, count(p.accepted_at) as accepted, sum(p.total_cents) as cents,
      coalesce(sum(p.accepted_cents) filter (where p.accepted_at is not null), 0) as accepted_cents
    from treatment_plans p join users u on u.id = p.${column}
    where p.clinic_id = ${ctx.clinic.id} and p.presented_at >= ${start} and p.presented_at < ${end}
    group by u.id, u.name order by accepted_cents desc, u.name`);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    presented: Number(row.presented),
    accepted: Number(row.accepted),
    cents: Number(row.cents),
    acceptedCents: Number(row.accepted_cents),
    rate: ratio(Number(row.accepted), Number(row.presented)),
  }));
}

export async function lostReasons(ctx: Ctx, period: Period) {
  authorize(ctx, "kpis:read");
  const { start, end } = rangeOf(period.from, period.to, ctx.clinic.timezone);
  const { rows } = await ctx.db.execute<{ reason: PlanLostReason; plans: string; cents: string }>(sql`
    select lost_reason as reason, count(*) as plans, sum(total_cents) as cents from treatment_plans
    where clinic_id = ${ctx.clinic.id} and stage = 'rejected' and closed_at >= ${start} and closed_at < ${end}
    group by lost_reason order by cents desc, reason`);
  return rows.map((row) => ({ reason: row.reason, plans: Number(row.plans), cents: Number(row.cents) }));
}

/** Open money by stage, today. */
export async function pipelineValue(ctx: Ctx) {
  authorize(ctx, "kpis:read");
  const { rows } = await ctx.db.execute<{ stage: PlanStage; plans: string; cents: string }>(sql`
    select stage, count(*) as plans, sum(coalesce(accepted_cents, total_cents)) as cents from treatment_plans
    where clinic_id = ${ctx.clinic.id} and stage in ('draft', 'presented', 'negotiation', 'accepted', 'financing_pending', 'in_treatment')
    group by stage`);
  const stages = [
    "draft",
    "presented",
    "negotiation",
    "accepted",
    "financing_pending",
    "in_treatment",
  ] as const;
  return stages.map((stage) => {
    const row = rows.find((r) => r.stage === stage);
    return { stage, plans: Number(row?.plans ?? 0), cents: Number(row?.cents ?? 0) };
  });
}

/** Presented and accepted euros by month of presentation, for the main chart. */
export async function acceptanceByMonth(ctx: Ctx, months = 6) {
  authorize(ctx, "kpis:read");
  const first = addMonths(startOfMonth(today(ctx.clinic.timezone, ctx.now())), 1 - months);
  const { rows } = await ctx.db.execute<{ month: string; presented: string; accepted: string }>(sql`
    select to_char(m.month, 'YYYY-MM-DD') as month, coalesce(sum(p.total_cents), 0) as presented,
      coalesce(sum(p.accepted_cents) filter (where p.accepted_at is not null), 0) as accepted
    from generate_series(${first}::date, ${first}::date + make_interval(months => ${months - 1}::int), interval '1 month') as m(month)
    left join treatment_plans p on p.clinic_id = ${ctx.clinic.id}
      and date_trunc('month', p.presented_at at time zone ${ctx.clinic.timezone}) = m.month
    group by m.month order by m.month`);
  return rows.map((row) => ({
    month: row.month,
    presentedCents: Number(row.presented),
    acceptedCents: Number(row.accepted),
  }));
}

export async function listSpend(ctx: Ctx) {
  authorize(ctx, "kpis:read");
  return ctx.db
    .select()
    .from(t.marketingSpend)
    .where(sql`${t.marketingSpend.clinicId} = ${ctx.clinic.id}`)
    .orderBy(sql`${t.marketingSpend.month} desc, ${t.marketingSpend.source}`)
    .limit(60);
}

const spendInput = z.object({
  source: z.string(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "invalid_date"),
  amount: v.cents,
});

/** Sets the marketing spend of one source in one month. */
export async function saveSpend(ctx: Ctx, input: z.input<typeof spendInput>) {
  authorize(ctx, "settings:manage");
  const data = spendInput.parse(input);
  const source = data.source as LeadSource;
  if (!t.marketingSpend.source.enumValues.includes(source)) throw new AppError("invalid", {}, "source");
  return write(ctx, async (w) => {
    await w.db
      .insert(t.marketingSpend)
      .values({ clinicId: w.clinic.id, source, month: `${data.month}-01`, amountCents: data.amount })
      .onConflictDoUpdate({
        target: [t.marketingSpend.clinicId, t.marketingSpend.source, t.marketingSpend.month],
        set: { amountCents: data.amount },
      });
    w.audit({
      action: "spend.saved",
      entity: "marketing_spend",
      changes: { source, month: data.month, amountCents: data.amount },
    });
  });
}
