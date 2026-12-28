import { CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { AgendaGrid } from "@/components/app/agenda-grid";
import { FilterBar, FilterSelect } from "@/components/app/filters";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { addDays, dayOf, isDay, startOfWeek, today } from "@/lib/time";
import { cn, query } from "@/lib/utils";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { listAppointments, listChairs, listProfessionals, withVisitHolders } from "@/server/modules/agenda";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("agenda") };
}

const VIEWS = ["chair", "professional", "week"] as const;
const params = z.object({
  date: z.string().refine(isDay).optional().catch(undefined),
  view: z.enum(VIEWS).catch("chair"),
  professional: z.uuid().optional().catch(undefined),
  chair: z.uuid().optional().catch(undefined),
});

export default async function AgendaPage({ searchParams }: PageProps<"/agenda">) {
  const ctx = await requirePage("agenda:read");
  const { timezone, opensAt, closesAt } = ctx.clinic;
  const filters = params.parse(await searchParams);
  const now = ctx.now();
  const day = filters.date ?? today(timezone, now);
  const { view } = filters;
  const monday = startOfWeek(day);
  const range = view === "week" ? { from: monday, to: addDays(monday, 5) } : { from: day, to: day };
  const [t, c, format, chairs, professionals, visits] = await Promise.all([
    getTranslations("agenda"),
    getTranslations("common"),
    formatters(ctx),
    listChairs(ctx),
    listProfessionals(ctx),
    listAppointments(ctx, { ...range, professionalId: filters.professional, chairId: filters.chair }),
  ]);
  const link = (next: Partial<typeof filters>) => `/agenda${query({ ...filters, date: day, ...next })}`;
  const step = (direction: 1 | -1) => addDays(day, direction * (view === "week" ? 7 : 1));
  const shown = visits.filter((item) => !item.appointment.status.includes("cancelled"));
  const cancelled = visits.length - shown.length;
  const columns =
    view === "week"
      ? Array.from({ length: 6 }, (_, i) => addDays(monday, i)).map((date) => ({
          id: date,
          title: format.day(date, "long"),
          date,
          isToday: date === today(timezone, now),
          items: shown.filter((item) => dayOf(item.appointment.startsAt, timezone) === date),
        }))
      : view === "chair"
        ? withVisitHolders(chairs, shown, (item) => item.chair)
            .filter((chair) => !filters.chair || chair.id === filters.chair)
            .map((chair) => ({
              id: chair.id,
              title: chair.name,
              inactive: chair.inactive,
              date: day,
              isToday: day === today(timezone, now),
              chairId: chair.id,
              items: shown.filter((item) => item.chair.id === chair.id),
            }))
        : withVisitHolders(professionals, shown, (item) => item.professional)
            .filter((user) => !filters.professional || user.id === filters.professional)
            .map((user) => ({
              id: user.id,
              title: user.name,
              inactive: user.inactive,
              date: day,
              isToday: day === today(timezone, now),
              professionalId: user.id,
              items: shown.filter((item) => item.professional.id === user.id),
            }));
  const canWrite = can(ctx, "agenda:write");
  return (
    <>
      <PageHeader
        title={
          view === "week"
            ? t("weekOf", { from: format.day(monday, "short"), to: format.day(addDays(monday, 5)) })
            : format.day(day, "long")
        }
        subtitle={
          t("count", { count: shown.length }) + (cancelled ? `, ${t("cancelled", { count: cancelled })}` : "")
        }
      >
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon">
            <Link
              href={link({ date: step(-1) })}
              aria-label={view === "week" ? t("previousWeek") : t("previousDay")}
            >
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <Button asChild>
            <Link href={link({ date: undefined })}>{c("today")}</Link>
          </Button>
          <Button asChild variant="ghost" size="icon">
            <Link href={link({ date: step(1) })} aria-label={view === "week" ? t("nextWeek") : t("nextDay")}>
              <ChevronRight aria-hidden />
            </Link>
          </Button>
        </div>
        {canWrite ? (
          <Button asChild variant="primary">
            <Link href={`/agenda/new?date=${day}`}>
              <CalendarPlus aria-hidden /> {t("book")}
            </Link>
          </Button>
        ) : null}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <nav aria-label={t("view")} className="flex rounded-control border border-control p-0.5">
          {VIEWS.map((name) => (
            <Link
              key={name}
              href={link({ view: name, chair: undefined, professional: undefined })}
              aria-current={view === name ? "page" : undefined}
              className={cn(
                "flex h-10 items-center rounded-[5px] px-4",
                view === name ? "bg-active font-medium" : "text-muted hover:text-text",
              )}
            >
              {t(`views.${name}`)}
            </Link>
          ))}
        </nav>
        <div className="-mb-4 grow sm:grow-0">
          <FilterBar
            action="/agenda"
            keep={{ view, date: day }}
            active={Boolean(filters.professional || filters.chair)}
            clearHref={link({ professional: undefined, chair: undefined })}
          >
            <FilterSelect
              name="professional"
              label={t("professional")}
              value={filters.professional}
              all={c("all")}
              options={professionals.map((user) => ({ value: user.id, label: user.name }))}
            />
            <FilterSelect
              name="chair"
              label={t("chair")}
              value={filters.chair}
              all={c("all")}
              options={chairs.map((chair) => ({ value: chair.id, label: chair.name }))}
            />
          </FilterBar>
        </div>
      </div>
      {columns.length === 0 ? (
        <EmptyState title={t("noColumnsTitle")}>{t("noColumnsBody")}</EmptyState>
      ) : (
        <AgendaGrid
          columns={columns}
          opensAt={opensAt}
          closesAt={closesAt}
          timezone={timezone}
          now={now}
          format={format}
          canBook={canWrite}
        />
      )}
    </>
  );
}
