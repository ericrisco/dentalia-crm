import { getTranslations } from "next-intl/server";
import { toCsv } from "@/lib/csv";
import { today } from "@/lib/time";
import { auditRead } from "@/server/context";
import { bySource, headline, parsePeriod } from "@/server/modules/kpis";
import { download } from "@/server/route";

/** Headline figures and the source table of a period, with amounts in euros. */
export async function GET(request: Request) {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  return download(async (ctx) => {
    const { period } = parsePeriod(params, today(ctx.clinic.timezone, ctx.now()));
    const [t, sources, figures, rows] = await Promise.all([
      getTranslations("reports"),
      getTranslations("enums.leadSource"),
      headline(ctx, period),
      bySource(ctx, period),
    ]);
    await auditRead(ctx, { action: "report.exported", entity: "report", changes: { ...period } });
    const euros = (cents: number | null) => (cents === null ? null : cents / 100);
    const summary: unknown[][] = [
      [t("kpi.acceptanceValue"), figures.acceptanceValueRate],
      [t("kpi.acceptance"), figures.acceptanceRate],
      [t("kpi.newPatients"), figures.newPatients],
      [t("columns.leads"), figures.newLeads],
      [t("kpi.response"), figures.medianResponseMinutes],
      [t("kpi.showRate"), figures.showRate],
      [t("kpi.started"), figures.startedRate],
      [t("kpi.noShowRate"), figures.noShowRate],
      [t("kpi.produced"), euros(figures.producedCents)],
      [t("kpi.collected"), euros(figures.collectedCents)],
    ];
    const table = rows.map((row) => [
      sources(row.source),
      row.leads,
      row.visits,
      row.patients,
      euros(row.acceptedCents),
      euros(row.spendCents),
      euros(row.cacCents),
    ]);
    const header = [
      t("source"),
      t("columns.leads"),
      t("columns.visits"),
      t("columns.patients"),
      t("columns.acceptedMoney"),
      t("columns.spend"),
      t("columns.cac"),
    ];
    return {
      name: `report-${period.from}-${period.to}.csv`,
      type: "text/csv",
      body: toCsv([t("from"), period.from, t("to"), period.to], [[], ...summary, [], header, ...table]),
    };
  });
}
