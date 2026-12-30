import { FileDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AcceptanceChart, BarList } from "@/components/app/charts";
import { FilterBar, FilterText } from "@/components/app/filters";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/ui/layout";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatters } from "@/i18n/format";
import { today } from "@/lib/time";
import { cn, query } from "@/lib/utils";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { quotesWaitingCount } from "@/server/modules/boards";
import {
  acceptanceByBand,
  acceptanceByMonth,
  byPerson,
  bySource,
  type Headline,
  headline,
  lostReasons,
  parsePeriod,
  PERIOD_PRESETS,
  pipelineValue,
  previousPeriod,
  recallCompliance,
} from "@/server/modules/kpis";
import { waitingLeads } from "@/server/modules/leads";
import { recallCounts } from "@/server/modules/recall";
import { SpendDialog } from "./spend-dialog";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("reports") };
}

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const ctx = await requirePage("kpis:read");
  const search = (await searchParams) as { period?: string; from?: string; to?: string };
  const day = today(ctx.clinic.timezone, ctx.now());
  const { preset, period } = parsePeriod(search, day);
  const before = previousPeriod(period);
  const [
    t,
    nav,
    enums,
    format,
    now,
    prior,
    recall,
    months,
    bands,
    sources,
    dentists,
    presenters,
    lost,
    pipeline,
    quotesWaiting,
    leadsWaiting,
    recallsDue,
  ] = await Promise.all([
    getTranslations("reports"),
    getTranslations("nav"),
    getTranslations("enums"),
    formatters(ctx),
    headline(ctx, period),
    headline(ctx, before),
    recallCompliance(ctx),
    acceptanceByMonth(ctx),
    acceptanceByBand(ctx, period),
    bySource(ctx, period),
    byPerson(ctx, period, "dentist"),
    byPerson(ctx, period, "presenter"),
    lostReasons(ctx, period),
    pipelineValue(ctx),
    // The Needs action block shows what is open today, whatever the period below.
    can(ctx, "plans:read") && can(ctx, "money:read") ? quotesWaitingCount(ctx) : null,
    can(ctx, "leads:read") ? waitingLeads(ctx, 0) : null,
    can(ctx, "recall:read") ? recallCounts(ctx) : null,
  ]);
  const minutesLimit = ctx.clinic.leadSlaMinutes;
  const needs = [
    quotesWaiting === null
      ? null
      : {
          key: "quotes",
          count: quotesWaiting,
          href: "/pipeline?board=plans&waiting=1",
          text: t("needsAction.quotes", { count: quotesWaiting }),
          none: t("needsAction.quotesNone"),
        },
    leadsWaiting === null
      ? null
      : {
          key: "leads",
          count: leadsWaiting.late,
          href: "/leads?late=1",
          text: t("needsAction.leads", { count: leadsWaiting.late, minutes: minutesLimit }),
          none: t("needsAction.leadsNone", { minutes: minutesLimit }),
        },
    recallsDue === null
      ? null
      : {
          key: "recalls",
          count: recallsDue.overdue,
          href: "/recall?view=overdue",
          text: t("needsAction.recalls", { count: recallsDue.overdue }),
          none: t("needsAction.recallsNone"),
        },
  ].filter((line) => line !== null);
  const minutes = (value: number | null) =>
    value === null
      ? "–"
      : value < 90
        ? t("minutes", { count: Math.round(value) })
        : t("hours", { count: Math.round(value / 6) / 10 });
  const points = (key: "showRate" | "acceptanceRate" | "acceptanceValueRate" | "startedRate") =>
    change(
      now[key],
      prior[key],
      (delta) => t("points", { value: `${delta > 0 ? "+" : "−"}${Math.abs(Math.round(delta * 100))}` }),
      0.005,
    );
  const units = (key: keyof Headline & ("newLeads" | "newPatients")) =>
    change(now[key], prior[key], (delta) => `${delta > 0 ? "+" : "−"}${Math.abs(delta)}`, 0.5);
  const speed = change(
    now.medianResponseMinutes,
    prior.medianResponseMinutes,
    (delta) => `${delta > 0 ? "+" : "−"}${minutes(Math.abs(delta))}`,
    0.5,
  );
  const tiles = [
    {
      key: "acceptanceValue",
      value: format.percent(now.acceptanceValueRate),
      detail: t("ofAmount", {
        part: format.money(now.acceptedOfPresentedCents),
        whole: format.money(now.presentedCents),
      }),
      delta: points("acceptanceValueRate"),
      good: 1,
    },
    {
      key: "acceptance",
      value: format.percent(now.acceptanceRate),
      detail: t("ofCount", { part: now.acceptedOfPresented, whole: now.presented }),
      delta: points("acceptanceRate"),
      good: 1,
    },
    {
      key: "newPatients",
      value: format.number(now.newPatients),
      detail: t("fromLeads", { count: now.newLeads }),
      delta: units("newPatients"),
      good: 1,
    },
    {
      key: "response",
      value: minutes(now.medianResponseMinutes),
      detail: t("answered", { part: now.answeredLeads, whole: now.newLeads }),
      delta: speed,
      good: -1,
    },
    {
      key: "showRate",
      value: format.percent(now.showRate),
      detail: t("cameOf", {
        part: now.firstVisits.attended,
        whole: now.firstVisits.attended + now.firstVisits.missed,
      }),
      delta: points("showRate"),
      good: 1,
    },
    {
      key: "started",
      value: format.percent(now.startedRate),
      detail: t("ofCount", { part: now.started, whole: now.accepted }),
      delta: points("startedRate"),
      good: 1,
    },
  ] as const;
  const openMoney = pipeline
    .filter((row) => row.stage === "presented" || row.stage === "negotiation")
    .reduce((sum, row) => sum + row.cents, 0);
  return (
    <>
      <PageHeader
        title={nav("reports")}
        subtitle={t("subtitle", {
          from: format.day(period.from),
          to: format.day(period.to),
          money: format.money(openMoney),
        })}
      >
        <Button asChild>
          <a
            href={`/api/reports${query(preset ? { period: preset } : { from: period.from, to: period.to })}`}
            download
          >
            <FileDown aria-hidden /> {t("export")}
          </a>
        </Button>
      </PageHeader>
      {needs.length > 0 ? (
        <Panel title={t("needsAction.title")} className="mb-5">
          <ul className="space-y-2">
            {needs.map((line) => (
              <li key={line.key}>
                {line.count > 0 ? (
                  <Link href={line.href} className="flex items-baseline gap-3 hover:underline">
                    <span className="text-2xl font-semibold tabular-nums">{format.number(line.count)}</span>
                    <span>{line.text}</span>
                  </Link>
                ) : (
                  <p className="text-muted">{line.none}</p>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <div className="mb-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <nav
          aria-label={t("period")}
          className="mb-4 flex flex-wrap rounded-control border border-control p-0.5"
        >
          {PERIOD_PRESETS.map((name) => (
            <Link
              key={name}
              href={`/reports?period=${name}`}
              aria-current={preset === name ? "page" : undefined}
              className={cn(
                "flex h-10 items-center rounded-[5px] px-4",
                preset === name ? "bg-active font-medium" : "text-muted hover:text-text",
              )}
            >
              {t(`periods.${name}`)}
            </Link>
          ))}
        </nav>
        <FilterBar action="/reports" active={preset === null} clearHref="/reports">
          <FilterText name="from" type="date" label={t("from")} value={period.from} />
          <FilterText name="to" type="date" label={t("to")} value={period.to} />
        </FilterBar>
      </div>
      <div className="space-y-5">
        <dl className="grid grid-cols-1 overflow-hidden rounded-card border border-border sm:grid-cols-2 xl:grid-cols-3">
          {tiles.map((tile) => (
            <div key={tile.key} className="-mt-px -ml-px border-t border-l border-border px-5 py-4">
              <dt>
                <details className="group">
                  <summary className="w-fit list-none text-muted underline decoration-dotted underline-offset-4 [&::-webkit-details-marker]:hidden">
                    {t(`kpi.${tile.key}`)}
                  </summary>
                  <p className="mt-1 mb-2 text-sm text-muted">{t(`formula.${tile.key}`)}</p>
                </details>
              </dt>
              <dd className="mt-1 text-3xl font-semibold tracking-tight">{tile.value}</dd>
              <dd className="mt-1 text-sm text-muted">
                {tile.detail}
                <span className="block">
                  {tile.delta ? (
                    <span
                      className={cn(
                        "font-medium",
                        Math.sign(tile.delta.value) === tile.good ? "text-positive" : "text-negative",
                      )}
                    >
                      {tile.delta.text}
                    </span>
                  ) : (
                    t("noChange")
                  )}{" "}
                  {t("versus", {
                    from: format.day(before.from, "short"),
                    to: format.day(before.to, "short"),
                  })}
                </span>
              </dd>
            </div>
          ))}
        </dl>
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Panel title={t("byMonth")} description={t("byMonthHint")}>
            <AcceptanceChart
              data={months}
              format={(cents) => format.money(Math.round(cents / 100) * 100)}
              monthLabel={(month) =>
                new Intl.DateTimeFormat(format.locale, { month: "short", timeZone: "UTC" }).format(
                  new Date(`${month}T00:00:00Z`),
                )
              }
              labels={{ presented: t("presented"), accepted: t("accepted"), summary: t("byMonth") }}
            />
          </Panel>
          <Panel title={t("openPipeline")} description={t("openPipelineHint")}>
            <BarList
              rows={pipeline.map((row) => ({
                key: row.stage,
                label: enums(`planStage.${row.stage}`),
                value: row.cents,
                text: format.money(row.cents),
                detail: String(row.plans),
              }))}
            />
          </Panel>
        </div>
        <Panel
          flush
          title={t("bySource")}
          description={t("bySourceHint")}
          actions={can(ctx, "settings:manage") ? <SpendDialog month={day.slice(0, 7)} /> : null}
        >
          <Table label={t("bySource")}>
            <thead>
              <tr>
                <Th>{t("source")}</Th>
                {(["leads", "visits", "patients", "acceptedMoney", "spend", "cac"] as const).map((key) => (
                  <Th key={key} className="text-right">
                    {t(`columns.${key}`)}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sources.map((row) => (
                <Tr key={row.source}>
                  <Td>{enums(`leadSource.${row.source}`)}</Td>
                  <Td className="text-right">{row.leads}</Td>
                  <Td className="text-right">{row.visits}</Td>
                  <Td className="text-right">{row.patients}</Td>
                  <Td className="text-right">{format.money(row.acceptedCents)}</Td>
                  <Td className="text-right">
                    {row.spendCents === null ? (
                      <span className="text-muted">–</span>
                    ) : (
                      format.money(row.spendCents)
                    )}
                  </Td>
                  <Td className="text-right">
                    {row.cacCents === null ? (
                      <span className="text-muted">–</span>
                    ) : (
                      format.money(row.cacCents)
                    )}
                  </Td>
                </Tr>
              ))}
              {sources.length === 0 ? (
                <Tr>
                  <Td colSpan={7} className="text-muted">
                    {t("nothingInPeriod")}
                  </Td>
                </Tr>
              ) : null}
            </tbody>
          </Table>
        </Panel>
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
          <Panel flush title={t("byBand")} description={t("byBandHint")}>
            <AcceptanceTable
              first={t("quoteSize")}
              t={t}
              rows={bands.map((row) => ({
                key: row.band,
                name: enums(`valueBand.${row.band}`),
                presented: row.presented,
                accepted: row.accepted,
                money: format.money(row.acceptedCents),
                rate: format.percent(row.rate),
              }))}
              empty={t("nothingInPeriod")}
            />
          </Panel>
          <Panel title={t("lost")} description={t("lostHint")}>
            {lost.length === 0 ? (
              <p className="text-muted">{t("lostNone")}</p>
            ) : (
              <BarList
                rows={lost.map((row) => ({
                  key: row.reason,
                  label: enums(`planLostReason.${row.reason}`),
                  value: row.cents,
                  text: format.money(row.cents),
                  detail: t("quotes", { count: row.plans }),
                }))}
              />
            )}
          </Panel>
          <Panel flush title={t("byDentist")}>
            <AcceptanceTable
              first={t("dentist")}
              t={t}
              rows={dentists.map((row) => ({
                key: row.id,
                name: row.name,
                presented: row.presented,
                accepted: row.accepted,
                money: format.money(row.acceptedCents),
                rate: format.percent(row.rate),
              }))}
              empty={t("nothingInPeriod")}
            />
          </Panel>
          <Panel flush title={t("byCoordinator")}>
            <AcceptanceTable
              first={t("coordinator")}
              t={t}
              rows={presenters.map((row) => ({
                key: row.id,
                name: row.name,
                presented: row.presented,
                accepted: row.accepted,
                money: format.money(row.acceptedCents),
                rate: format.percent(row.rate),
              }))}
              empty={t("nothingInPeriod")}
            />
          </Panel>
        </div>
        <dl className="grid grid-cols-1 overflow-hidden rounded-card border border-border sm:grid-cols-2 xl:grid-cols-4">
          {[
            { key: "produced" as const, value: format.money(now.producedCents) },
            { key: "collected" as const, value: format.money(now.collectedCents) },
            { key: "noShowRate" as const, value: format.percent(now.noShowRate) },
            { key: "recall" as const, value: format.percent(recall.rate) },
          ].map((tile) => (
            <div key={tile.key} className="-mt-px -ml-px border-t border-l border-border px-5 py-4">
              <dt className="text-muted">{t(`kpi.${tile.key}`)}</dt>
              <dd className="mt-1 text-2xl font-semibold">{tile.value}</dd>
              <dd className="mt-1 text-sm text-muted">{t(`formula.${tile.key}`)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  );
}

/** Null when there is nothing to compare or the change is too small to print. */
function change(
  now: number | null,
  before: number | null,
  text: (delta: number) => string,
  threshold: number,
) {
  if (now === null || before === null) return null;
  const value = now - before;
  return Math.abs(value) < threshold ? null : { value, text: text(value) };
}

function AcceptanceTable({
  first,
  rows,
  empty,
  t,
}: {
  first: string;
  rows: { key: string; name: string; presented: number; accepted: number; money: string; rate: string }[];
  empty: string;
  t: (key: "presented" | "accepted" | "columns.acceptedMoney" | "rate") => string;
}) {
  return (
    <Table label={first}>
      <thead>
        <tr>
          <Th>{first}</Th>
          <Th className="text-right">{t("presented")}</Th>
          <Th className="text-right">{t("accepted")}</Th>
          <Th className="text-right">{t("columns.acceptedMoney")}</Th>
          <Th className="text-right">{t("rate")}</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <Tr key={row.key}>
            <Td>{row.name}</Td>
            <Td className="text-right">{row.presented}</Td>
            <Td className="text-right">{row.accepted}</Td>
            <Td className="text-right whitespace-nowrap">{row.money}</Td>
            <Td className="text-right font-medium">{row.rate}</Td>
          </Tr>
        ))}
        {rows.length === 0 ? (
          <Tr>
            <Td colSpan={5} className="text-muted">
              {empty}
            </Td>
          </Tr>
        ) : null}
      </tbody>
    </Table>
  );
}
