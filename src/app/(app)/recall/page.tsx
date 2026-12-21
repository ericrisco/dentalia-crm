import { CalendarPlus, FileDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";
import { FilterBar, FilterSelect, FilterText, LinkTabs } from "@/components/app/filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/form";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { RECALL_TYPES } from "@/lib/domain";
import { fullName } from "@/lib/format";
import { today } from "@/lib/time";
import { query } from "@/lib/utils";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { listLapsed, listRecall, recallCounts, recallFilters } from "@/server/modules/recall";
import { recallContactAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("recall") };
}

export default async function RecallPage({ searchParams }: PageProps<"/recall">) {
  const ctx = await requirePage("recall:read");
  const filters = recallFilters.parse(await searchParams);
  const day = today(ctx.clinic.timezone, ctx.now());
  const month = filters.month ?? day.slice(0, 7);
  const lapsedView = filters.view === "lapsed";
  const [t, nav, c, types, channels, format, counts, due, lapsed] = await Promise.all([
    getTranslations("recall"),
    getTranslations("nav"),
    getTranslations("common"),
    getTranslations("enums.recallType"),
    getTranslations("enums.channel"),
    formatters(ctx),
    recallCounts(ctx),
    lapsedView ? [] : listRecall(ctx, filters),
    listLapsed(ctx),
  ]);
  const canWrite = can(ctx, "recall:write");
  const canBook = can(ctx, "agenda:write");
  const rows: {
    key: string;
    patient: (typeof lapsed)[number]["patient"];
    middle: ReactNode;
    state: ReactNode;
    action: ReactNode;
  }[] = lapsedView
    ? lapsed.map(({ patient, lastVisitAt }) => ({
        key: patient.id,
        patient,
        middle: t("lastVisit", { date: format.date(lastVisitAt) }),
        state: null,
        action: null,
      }))
    : due.map(({ recall, patient, nextVisitAt }) => ({
        key: recall.id,
        patient,
        middle: (
          <>
            {types(recall.type)}
            <span
              className={`block text-sm ${recall.dueOn < day && !nextVisitAt ? "font-medium text-negative" : "text-muted"}`}
            >
              {t("dueOn", { date: format.day(recall.dueOn) })}
            </span>
          </>
        ),
        state: nextVisitAt ? (
          <Badge tone="positive">{t("booked", { date: format.date(nextVisitAt) })}</Badge>
        ) : recall.lastContactAt ? (
          <span className="text-sm text-muted">
            {t("reminded", { date: format.date(recall.lastContactAt) })}
          </span>
        ) : null,
        action:
          canWrite && !nextVisitAt ? (
            <ActionButton
              action={recallContactAction.bind(null, recall.id)}
              hidden={{ channel: patient.preferredChannel }}
              size="sm"
              variant="ghost"
              success={t("contactSaved")}
            >
              {t("markReminded")}
            </ActionButton>
          ) : null,
      }));
  return (
    <>
      <PageHeader title={nav("recall")} subtitle={t("subtitle")}>
        {!lapsedView && rows.length > 0 ? (
          <Button asChild>
            <a
              href={`/api/recall${query({ view: filters.view, month: filters.month, type: filters.type })}`}
              download
            >
              <FileDown aria-hidden /> {c("exportCsv")}
            </a>
          </Button>
        ) : null}
      </PageHeader>
      <LinkTabs
        label={nav("recall")}
        tabs={[
          { href: "/recall?view=month", label: t("month"), active: filters.view === "month" },
          {
            href: "/recall?view=overdue",
            label: t("overdue"),
            count: counts.overdue,
            active: filters.view === "overdue",
          },
          { href: "/recall?view=lapsed", label: t("lapsed"), count: lapsed.length, active: lapsedView },
        ]}
      />
      {lapsedView ? (
        <p className="mb-4 text-muted">{t("lapsedHint")}</p>
      ) : (
        <FilterBar
          action="/recall"
          keep={{ view: filters.view }}
          active={Boolean(filters.type || filters.month)}
          clearHref={`/recall?view=${filters.view}`}
        >
          {filters.view === "month" ? (
            <FilterText name="month" type="month" label={t("monthLabel")} value={month} />
          ) : null}
          <FilterSelect
            name="type"
            label={t("type")}
            value={filters.type}
            all={c("all")}
            options={RECALL_TYPES.map((value) => ({ value, label: types(value) }))}
          />
        </FilterBar>
      )}
      {rows.length === 0 ? (
        <EmptyState
          title={
            lapsedView
              ? t("lapsedNone")
              : filters.view === "overdue"
                ? t("overdueNone")
                : t("monthNone", { month: format.day(`${month}-01`, "month") })
          }
        >
          {lapsedView ? t("lapsedNoneBody") : t("noneBody")}
        </EmptyState>
      ) : (
        <Panel flush>
          <ul className="divide-y divide-rule">
            {rows.map(({ key, patient, middle, state, action }) => (
              <li
                key={key}
                className="grid grid-cols-1 items-center gap-x-5 gap-y-2 px-5 py-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.9fr)_300px]"
              >
                <div className="min-w-0">
                  <Link
                    href={`/patients/${patient.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {fullName(patient)}
                  </Link>
                  <span className="block truncate text-sm text-muted">
                    {channels(patient.preferredChannel)} · {patient.phone ?? patient.email ?? c("unknown")}
                  </span>
                </div>
                <div>{middle}</div>
                <div>{state}</div>
                <div className="flex flex-wrap gap-1 md:justify-end">
                  {action}
                  {canBook ? (
                    <Button asChild size="sm">
                      <Link href={`/agenda/new?patient=${patient.id}&type=recall`}>
                        <CalendarPlus aria-hidden /> {t("book")}
                      </Link>
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
