import { CalendarPlus, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ChairDay, visitName } from "@/components/app/chair-day";
import { VisitStatusBadge } from "@/components/app/status";
import { TaskCheck } from "@/components/app/task-check";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { fullName, planRef } from "@/lib/format";
import { addDays, dayOf, today } from "@/lib/time";
import { requireCtx } from "@/server/auth/current";
import { can } from "@/server/context";
import {
  acceptedWithoutVisit,
  listAppointments,
  listChairs,
  visitsToConfirm,
  withVisitHolders,
} from "@/server/modules/agenda";
import { quotesToFollowUp } from "@/server/modules/boards";
import { waitingLeads } from "@/server/modules/leads";
import { listTasks } from "@/server/modules/tasks";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("today") };
}

export default async function TodayPage() {
  const ctx = await requireCtx();
  const { timezone, opensAt, closesAt, leadSlaMinutes } = ctx.clinic;
  const now = ctx.now();
  const day = today(timezone, now);
  const next = addDays(day, 1);
  const agenda = can(ctx, "agenda:read");
  const money = can(ctx, "plans:read") && can(ctx, "money:read");
  const [t, nav, interests, sources, format, visits, tomorrow, chairs, leads, quotes, tasks, idle] =
    await Promise.all([
      getTranslations("today"),
      getTranslations("nav"),
      getTranslations("enums.leadInterest"),
      getTranslations("enums.leadSource"),
      formatters(ctx),
      agenda ? listAppointments(ctx, { from: day, to: day }) : [],
      agenda ? visitsToConfirm(ctx, next) : [],
      listChairs(ctx),
      can(ctx, "leads:read") ? waitingLeads(ctx, 5) : null,
      money ? quotesToFollowUp(ctx, day, 5) : null,
      can(ctx, "tasks:read") ? listTasks(ctx, { owner: "mine", due: "today", page: 1 }, 6) : null,
      money ? acceptedWithoutVisit(ctx, 4) : null,
    ]);
  const todays = visits.filter((item) => dayOf(item.appointment.startsAt, timezone) === day);
  const live = todays.filter((item) => !item.appointment.status.includes("cancelled"));
  const upcoming = live.filter(
    (item) => item.appointment.endsAt > now && item.appointment.status !== "attended",
  );
  const summary = [
    can(ctx, "agenda:read") ? t("summaryVisits", { count: live.length }) : null,
    leads?.late ? t("summaryLate", { count: leads.late, minutes: leadSlaMinutes }) : null,
    quotes?.total ? t("summaryQuotes", { count: quotes.total, amount: format.money(quotes.cents) }) : null,
  ].filter(Boolean);
  return (
    <>
      <PageHeader
        title={`${nav("today")}, ${format.day(day, "long")}`}
        subtitle={summary.join(" · ") || t("nothingPending")}
      >
        {can(ctx, "leads:write") ? (
          <Button asChild>
            <Link href="/leads/new">
              <UserPlus aria-hidden /> {t("newLead")}
            </Link>
          </Button>
        ) : null}
        {can(ctx, "agenda:write") ? (
          <Button asChild variant="primary">
            <Link href="/agenda/new">
              <CalendarPlus aria-hidden /> {t("newVisit")}
            </Link>
          </Button>
        ) : null}
      </PageHeader>
      <div className="space-y-5">
        {can(ctx, "agenda:read") ? (
          <Panel
            flush
            title={t("rooms")}
            description={
              <Link
                href={`/agenda/confirm?date=${next}`}
                className="text-accent underline underline-offset-4"
              >
                {tomorrow.length > 0
                  ? t("unconfirmedTomorrow", { count: tomorrow.length })
                  : t("allConfirmed")}
              </Link>
            }
            actions={
              <Button asChild size="sm" variant="ghost">
                <Link href="/agenda">{t("openAgenda")}</Link>
              </Button>
            }
          >
            <ChairDay
              items={live}
              chairs={withVisitHolders(chairs, live, (item) => item.chair)}
              opensAt={opensAt}
              closesAt={closesAt}
              timezone={timezone}
              now={now}
              format={format}
            />
            <ul className="divide-y divide-rule px-5 pb-3 md:hidden">
              {upcoming.slice(0, 5).map((item) => (
                <li key={item.appointment.id}>
                  <Link href={`/agenda/${item.appointment.id}`} className="flex items-center gap-3 py-3">
                    <span className="w-14 font-medium">{format.time(item.appointment.startsAt)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{visitName(item)}</span>
                      <span className="block truncate text-sm text-muted">{item.chair.name}</span>
                    </span>
                    <VisitStatusBadge status={item.appointment.status} />
                  </Link>
                </li>
              ))}
              {upcoming.length === 0 ? <li className="py-3 text-muted">{t("noMoreVisits")}</li> : null}
            </ul>
          </Panel>
        ) : null}
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
          {leads ? (
            <Panel
              flush
              title={t("leadsTitle")}
              description={
                leads.late > 0
                  ? t("leadsLate", { count: leads.late, minutes: leadSlaMinutes })
                  : t("leadsOnTime")
              }
              actions={<ViewAll href="/leads" label={t("allLeads")} />}
            >
              <ul className="divide-y divide-rule border-t border-rule">
                {leads.rows.map((lead) => {
                  const late = now.getTime() - lead.createdAt.getTime() > leadSlaMinutes * 60_000;
                  return (
                    <li key={lead.id}>
                      <Link
                        href={`/leads/${lead.id}`}
                        className="flex items-center gap-4 px-5 py-3 hover:bg-raised"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{lead.name}</span>
                          <span className="block truncate text-sm text-muted">
                            {interests(lead.interest)} · {sources(lead.source)}
                          </span>
                        </span>
                        <Badge tone={late ? "negative" : "neutral"}>
                          {t("waiting", { time: format.waited(lead.createdAt) })}
                        </Badge>
                      </Link>
                    </li>
                  );
                })}
                {leads.rows.length === 0 ? <li className="px-5 py-4 text-muted">{t("leadsNone")}</li> : null}
              </ul>
            </Panel>
          ) : null}
          {quotes ? (
            <Panel
              flush
              title={t("quotesTitle")}
              description={t("quotesHint")}
              actions={<ViewAll href="/pipeline" label={t("openPipeline")} />}
            >
              <ul className="divide-y divide-rule border-t border-rule">
                {quotes.rows.map(({ plan, patient }) => (
                  <li key={plan.id}>
                    <Link
                      href={`/plans/${plan.id}`}
                      className="flex items-center gap-4 px-5 py-3 hover:bg-raised"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{fullName(patient)}</span>
                        <span className="block truncate text-sm text-muted">
                          {planRef(plan.number)} · {plan.title}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block font-medium">{format.money(plan.totalCents)}</span>
                        <span
                          className={`block text-sm ${plan.nextFollowupOn === null || plan.nextFollowupOn < day ? "text-negative" : "text-muted"}`}
                        >
                          {plan.nextFollowupOn ? format.relativeDay(plan.nextFollowupOn) : t("noDate")}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
                {quotes.rows.length === 0 ? (
                  <li className="px-5 py-4 text-muted">{t("quotesNone")}</li>
                ) : null}
              </ul>
            </Panel>
          ) : null}
          {tasks ? (
            <Panel
              flush
              title={t("tasksTitle")}
              description={
                tasks.counts.overdue > 0
                  ? t("tasksOverdue", { count: tasks.counts.overdue })
                  : t("tasksOnTime")
              }
              actions={<ViewAll href="/tasks" label={t("allTasks")} />}
            >
              <ul className="divide-y divide-rule border-t border-rule">
                {tasks.rows.map((row) => (
                  <li key={row.task.id} className="flex items-center gap-2 px-3 py-1.5">
                    {can(ctx, "tasks:write") ? <TaskCheck id={row.task.id} title={row.task.title} /> : null}
                    <span className="min-w-0 flex-1 py-1.5">
                      <span className="block truncate">{row.task.title}</span>
                      <span className="block truncate text-sm text-muted">
                        {row.patient ? fullName(row.patient) : (row.lead?.name ?? t("internal"))}
                      </span>
                    </span>
                  </li>
                ))}
                {tasks.rows.length === 0 ? <li className="px-5 py-4 text-muted">{t("tasksNone")}</li> : null}
              </ul>
            </Panel>
          ) : null}
          {idle ? (
            <Panel flush title={t("idleTitle")} description={t("idleHint")}>
              <ul className="divide-y divide-rule border-t border-rule">
                {idle.rows.map(({ plan, patient }) => (
                  <li key={plan.id} className="flex items-center gap-4 px-5 py-3">
                    <Link href={`/plans/${plan.id}`} className="min-w-0 flex-1 hover:underline">
                      <span className="block truncate font-medium">{fullName(patient)}</span>
                      <span className="block truncate text-sm text-muted">
                        {t("idleSince", { ref: planRef(plan.number), date: format.date(plan.acceptedAt) })}
                      </span>
                    </Link>
                    {can(ctx, "agenda:write") ? (
                      <Button asChild size="sm">
                        <Link href={`/agenda/new?patient=${plan.patientId}&plan=${plan.id}`}>
                          {t("book")}
                        </Link>
                      </Button>
                    ) : null}
                  </li>
                ))}
                {idle.rows.length === 0 ? <li className="px-5 py-4 text-muted">{t("idleNone")}</li> : null}
              </ul>
            </Panel>
          ) : null}
        </div>
        {!can(ctx, "agenda:read") && !leads && !tasks ? (
          <EmptyState
            title={t("dpoTitle")}
            action={
              <Button asChild>
                <Link href="/audit">{nav("audit")}</Link>
              </Button>
            }
          >
            {t("dpoBody")}
          </EmptyState>
        ) : null}
      </div>
    </>
  );
}

function ViewAll({ href, label }: { href: string; label: string }) {
  return (
    <Button asChild size="sm" variant="ghost">
      <Link href={href}>{label}</Link>
    </Button>
  );
}
