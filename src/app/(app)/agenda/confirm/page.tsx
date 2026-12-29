import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { BackLink } from "@/components/app/back-link";
import { visitName } from "@/components/app/chair-day";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { addDays, isDay, today } from "@/lib/time";
import { cn } from "@/lib/utils";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { visitsToConfirm } from "@/server/modules/agenda";
import { ConfirmList, type ConfirmRow } from "./confirm-list";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("agenda.confirmList"))("title") };
}

const params = z.object({ date: z.string().refine(isDay).optional().catch(undefined) });

export default async function ConfirmPage({ searchParams }: PageProps<"/agenda/confirm">) {
  const ctx = await requirePage("agenda:read");
  const todayDay = today(ctx.clinic.timezone, ctx.now());
  const tomorrow = addDays(todayDay, 1);
  const day = params.parse(await searchParams).date ?? tomorrow;
  const [t, agenda, nav, channels, format, visits] = await Promise.all([
    getTranslations("agenda.confirmList"),
    getTranslations("agenda"),
    getTranslations("nav"),
    getTranslations("enums.channel"),
    formatters(ctx),
    visitsToConfirm(ctx, day),
  ]);
  const canPatients = can(ctx, "patients:read");
  const canLeads = can(ctx, "leads:read");
  // Only what a row shows reaches the browser.
  const rows: ConfirmRow[] = visits.map((item) => {
    const { appointment, patient, lead } = item;
    const phone = patient?.phone ?? lead?.phone ?? null;
    return {
      id: appointment.id,
      time: format.time(appointment.startsAt),
      name: visitName(item),
      href: patient
        ? canPatients
          ? `/patients/${patient.id}`
          : null
        : lead && canLeads
          ? `/leads/${lead.id}`
          : null,
      phone,
      tel: phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : null,
      professional: item.professional.name,
      room: item.chair.name,
      channel: patient ? channels(patient.preferredChannel) : null,
    };
  });
  const dayName = format.day(day, "long");
  const link = (date: string) => `/agenda/confirm?date=${date}`;
  return (
    <>
      <PageHeader
        title={t("heading", { day: dayName })}
        titleId="confirm-title"
        subtitle={t("subtitle", { count: rows.length })}
        back={<BackLink href={`/agenda?date=${day}`} label={nav("agenda")} />}
      >
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon">
            <Link href={link(addDays(day, -1))} aria-label={agenda("previousDay")}>
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href={link(todayDay)} aria-current={day === todayDay ? "date" : undefined}>
              {t("today")}
            </Link>
          </Button>
          <Button
            asChild
            className={cn(
              day === tomorrow && "border-primary bg-primary font-semibold text-white hover:bg-primary-hover",
            )}
          >
            <Link href={link(tomorrow)} aria-current={day === tomorrow ? "date" : undefined}>
              {t("tomorrow")}
            </Link>
          </Button>
          <Button asChild variant="ghost" size="icon">
            <Link href={link(addDays(day, 1))} aria-label={agenda("nextDay")}>
              <ChevronRight aria-hidden />
            </Link>
          </Button>
        </div>
        <form action="/agenda/confirm" className="flex items-end gap-2">
          <label>
            <span className="sr-only">{t("day")}</span>
            <input key={day} type="date" name="date" defaultValue={day} className="control w-auto" />
          </label>
          <Button type="submit">{t("show")}</Button>
        </form>
      </PageHeader>
      <ConfirmList
        rows={rows}
        canWrite={can(ctx, "agenda:write")}
        titleId="confirm-title"
        empty={
          <EmptyState
            title={t("emptyTitle", { day: dayName })}
            action={
              <Button asChild>
                <Link href={`/agenda?date=${day}`}>{t("openAgenda")}</Link>
              </Button>
            }
          >
            {t("emptyBody")}
          </EmptyState>
        }
      />
    </>
  );
}
