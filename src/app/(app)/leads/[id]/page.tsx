import { CalendarPlus, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";
import { BackLink } from "@/components/app/back-link";
import { AssignLead, ConvertLead, LogContact, MarkLost } from "@/components/app/lead-dialogs";
import { LeadStageBadge, VisitStatusBadge } from "@/components/app/status";
import { TaskCheck } from "@/components/app/task-check";
import { NewTask } from "@/components/app/task-dialog";
import { TimelineList } from "@/components/app/timeline-list";
import { Button } from "@/components/ui/button";
import { ActionButton, ActionForm, SubmitButton, TextareaField } from "@/components/ui/form";
import { Facts, Notice, PageHeader, Panel } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { fullName } from "@/lib/format";
import { today } from "@/lib/time";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { getLead } from "@/server/modules/leads";
import { openTasksFor } from "@/server/modules/tasks";
import { timeline } from "@/server/modules/timeline";
import { staffOptions } from "@/server/modules/users";
import { page as pageSchema } from "@/server/validation";
import { leadNoteAction, moveLeadAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("leads") };
}

export default async function LeadPage({ params, searchParams }: PageProps<"/leads/[id]">) {
  const ctx = await requirePage("leads:read");
  const { id } = await params;
  const query = await searchParams;
  const page = pageSchema.parse(query.page);
  const { lead, appointments, owner, referrer } = await orNotFound(getLead(ctx, id));
  const [t, nav, c, timelineT, tasksT, sources, interests, reasons, types, format, history, tasks, staff] =
    await Promise.all([
      getTranslations("leads"),
      getTranslations("nav"),
      getTranslations("common"),
      getTranslations("timeline"),
      getTranslations("tasks"),
      getTranslations("enums.leadSource"),
      getTranslations("enums.leadInterest"),
      getTranslations("enums.leadLostReason"),
      getTranslations("enums.appointmentType"),
      formatters(ctx),
      timeline(ctx, { leadId: id }, page),
      can(ctx, "tasks:read") ? openTasksFor(ctx, { leadId: id }) : [],
      staffOptions(ctx),
    ]);
  const canWrite = can(ctx, "leads:write");
  const open = lead.stage !== "converted" && lead.stage !== "lost";
  const waitingMinutes = (ctx.now().getTime() - lead.createdAt.getTime()) / 60_000;
  const answerMinutes = lead.firstResponseAt
    ? (lead.firstResponseAt.getTime() - lead.createdAt.getTime()) / 60_000
    : null;
  const canBook =
    canWrite && can(ctx, "agenda:write") && (lead.stage === "new" || lead.stage === "contacted");
  return (
    <>
      <PageHeader
        title={lead.name}
        badge={<LeadStageBadge stage={lead.stage} />}
        subtitle={`${interests(lead.interest)} · ${sources(lead.source)}`}
        back={<BackLink href="/leads" label={nav("leads")} />}
      >
        {canWrite && lead.stage !== "converted" ? (
          <Button asChild>
            <Link href={`/leads/${id}/edit`}>
              <Pencil aria-hidden /> {c("edit")}
            </Link>
          </Button>
        ) : null}
        {canWrite && open ? (
          <>
            <MarkLost leadId={id} name={lead.name} />
            {can(ctx, "patients:write") ? (
              <ConvertLead leadId={id} name={lead.name} primary={lead.stage === "attended"} />
            ) : null}
            <LogContact leadId={id} primary={!lead.firstResponseAt} />
            {canBook ? (
              <Button asChild variant={lead.firstResponseAt ? "primary" : "secondary"}>
                <Link href={`/agenda/new?lead=${id}`}>
                  <CalendarPlus aria-hidden /> {t("bookVisit")}
                </Link>
              </Button>
            ) : null}
          </>
        ) : null}
        {canWrite && lead.stage === "lost" ? (
          <ActionButton
            action={moveLeadAction.bind(null, id)}
            hidden={{ stage: lead.firstResponseAt ? "contacted" : "new" }}
            success={t("moved")}
          >
            {t("reopen")}
          </ActionButton>
        ) : null}
        {lead.patientId && can(ctx, "patients:read") ? (
          <Button asChild variant="primary">
            <Link href={`/patients/${lead.patientId}`}>{t("patientRecord")}</Link>
          </Button>
        ) : null}
      </PageHeader>
      {query.updated === "1" ? (
        <div className="mb-5">
          <Notice tone="positive" role="status">
            {t("updated")}
          </Notice>
        </div>
      ) : null}
      {lead.stage === "new" && !lead.firstResponseAt ? (
        <div className="mb-5">
          <Notice tone={waitingMinutes > ctx.clinic.leadSlaMinutes ? "negative" : "warning"}>
            <span className="font-medium">{t("waitingFor", { time: format.waited(lead.createdAt) })}.</span>{" "}
            {t("overLimit", { minutes: ctx.clinic.leadSlaMinutes })}
          </Notice>
        </div>
      ) : null}
      {lead.stage === "lost" && lead.lostReason ? (
        <div className="mb-5">
          <Notice tone="neutral">
            {reasons(lead.lostReason)}
            {lead.lostNote ? `. ${lead.lostNote}` : ""}
          </Notice>
        </div>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          {lead.message ? (
            <Panel title={t("message")} description={t("untrusted")}>
              <blockquote className="max-w-prose break-words whitespace-pre-wrap">{lead.message}</blockquote>
            </Panel>
          ) : null}
          <Panel title={timelineT("title")}>
            {can(ctx, "notes:commercial:write") ? (
              <div className="mb-6">
                <ActionForm action={leadNoteAction.bind(null, id)} success={t("noteAdded")} reset>
                  <TextareaField name="body" label={t("addNote")} rows={2} maxLength={5000} />
                  <SubmitButton variant="secondary" size="sm">
                    {c("add")}
                  </SubmitButton>
                </ActionForm>
              </div>
            ) : null}
            <TimelineList
              items={history.items}
              format={format}
              olderHref={history.hasMore ? `?page=${page + 1}` : undefined}
              newerHref={page > 1 ? `?page=${page - 1}` : undefined}
            />
          </Panel>
        </div>
        <div className="space-y-5">
          <Panel title={t("details")}>
            <Facts
              items={[
                [
                  c("phone"),
                  lead.phone ? (
                    <a
                      href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`}
                      className="text-accent underline underline-offset-4"
                    >
                      {lead.phone}
                    </a>
                  ) : null,
                ],
                [
                  c("email"),
                  lead.email ? (
                    <a href={`mailto:${lead.email}`} className="text-accent underline underline-offset-4">
                      {lead.email}
                    </a>
                  ) : null,
                ],
                [t("source"), sources(lead.source)],
                ...(lead.campaign ? [[t("campaign"), lead.campaign] as [string, string]] : []),
                ...(referrer
                  ? [
                      [
                        t("referrer"),
                        <Link
                          key="r"
                          href={`/patients/${referrer.id}`}
                          className="text-accent underline underline-offset-4"
                        >
                          {fullName(referrer)}
                        </Link>,
                      ] as [string, ReactNode],
                    ]
                  : []),
                [t("language"), lead.preferredLocale === "en" ? "English" : "Español"],
                [t("arrived"), format.dateTime(lead.createdAt)],
                [
                  t("firstAnswer"),
                  answerMinutes === null
                    ? null
                    : t("answeredIn", {
                        time: format.waited(new Date(ctx.now().getTime() - answerMinutes * 60_000)),
                      }),
                ],
                [
                  t("owner"),
                  <span key="o" className="inline-flex items-baseline gap-3">
                    {owner ?? c("unassigned")}
                    {canWrite ? <AssignLead leadId={id} ownerId={lead.ownerId} staff={staff} /> : null}
                  </span>,
                ],
              ]}
            />
          </Panel>
          <Panel title={t("visits")}>
            {appointments.length === 0 ? <p className="text-muted">{t("visitsNone")}</p> : null}
            <ul className="divide-y divide-rule">
              {appointments.map((visit) => (
                <li key={visit.id}>
                  <Link
                    href={`/agenda/${visit.id}`}
                    className="flex items-center justify-between gap-3 py-2.5 hover:underline"
                  >
                    <span>
                      <span className="block">{format.dateTime(visit.startsAt)}</span>
                      <span className="block text-sm text-muted">
                        {types(visit.type)} · {visit.professional}
                      </span>
                    </span>
                    <VisitStatusBadge status={visit.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
          {can(ctx, "tasks:read") ? (
            <Panel
              title={tasksT("openTitle")}
              actions={
                can(ctx, "tasks:write") ? (
                  <NewTask
                    staff={staff}
                    me={ctx.actor.userId!}
                    today={today(ctx.clinic.timezone, ctx.now())}
                    subject={{ leadId: id }}
                  />
                ) : null
              }
            >
              {tasks.length === 0 ? <p className="text-muted">{tasksT("openNone")}</p> : null}
              <ul className="-ml-2">
                {tasks.map(({ task }) => (
                  <li key={task.id} className="flex items-center gap-1">
                    {can(ctx, "tasks:write") ? <TaskCheck id={task.id} title={task.title} /> : null}
                    <span className="flex-1">{task.title}</span>
                    <span className="text-sm text-muted">{format.relativeDay(task.dueOn)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}
