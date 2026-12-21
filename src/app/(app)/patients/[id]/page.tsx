import { CalendarPlus, FileDown, Pencil, Plus, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";
import { BackLink } from "@/components/app/back-link";
import { LinkTabs } from "@/components/app/filters";
import {
  ArchivePatient,
  CONSENT_ORDER,
  ConsentRow,
  NoteForm,
  RecallDialog,
} from "@/components/app/patient-dialogs";
import { PlanStageBadge, VisitStatusBadge } from "@/components/app/status";
import { TaskCheck } from "@/components/app/task-check";
import { NewTask } from "@/components/app/task-dialog";
import { TimelineList } from "@/components/app/timeline-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, Facts, Notice, PageHeader, Panel } from "@/components/ui/layout";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatters } from "@/i18n/format";
import { type NoteKind, NOTE_KINDS } from "@/lib/domain";
import { fullName, planRef } from "@/lib/format";
import { ageOn, today } from "@/lib/time";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { can, type Ctx } from "@/server/context";
import { patientAppointments } from "@/server/modules/agenda";
import { openPatient, patientConsents } from "@/server/modules/patients";
import { patientPlans } from "@/server/modules/plans";
import { patientRecall } from "@/server/modules/recall";
import { openTasksFor } from "@/server/modules/tasks";
import { patientNotes, timeline } from "@/server/modules/timeline";
import { staffOptions } from "@/server/modules/users";
import { page as pageSchema } from "@/server/validation";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("patients"))("record") };
}

const TABS = ["history", "plans", "visits", "clinical", "privacy"] as const;
type Tab = (typeof TABS)[number];

export default async function PatientPage({ params, searchParams }: PageProps<"/patients/[id]">) {
  const ctx = await requirePage("patients:read");
  const { id } = await params;
  const search = await searchParams;
  const available = TABS.filter((tab) => (tab === "clinical" ? can(ctx, "notes:clinical:read") : true));
  const tab: Tab = available.find((name) => name === search.tab) ?? "history";
  const patient = await orNotFound(openPatient(ctx, id));
  const [t, nav, c, tasksT, sources, channels, statuses, recallTypes, format, recall, tasks, staff] =
    await Promise.all([
      getTranslations("patients"),
      getTranslations("nav"),
      getTranslations("common"),
      getTranslations("tasks"),
      getTranslations("enums.leadSource"),
      getTranslations("enums.channel"),
      getTranslations("enums.patientStatus"),
      getTranslations("enums.recallType"),
      formatters(ctx),
      patientRecall(ctx, id),
      can(ctx, "tasks:read") ? openTasksFor(ctx, { patientId: id }) : [],
      staffOptions(ctx),
    ]);
  const day = today(ctx.clinic.timezone, ctx.now());
  const canWrite = can(ctx, "patients:write");
  const personLink = (person: { id: string; firstName: string; lastName: string }) => (
    <Link href={`/patients/${person.id}`} className="text-accent underline underline-offset-4">
      {fullName(person)}
    </Link>
  );
  const facts: [string, ReactNode][] = [
    [
      t("birthDate"),
      patient.birthDate
        ? `${format.day(patient.birthDate)} (${t("age", { count: ageOn(patient.birthDate, day) })})`
        : null,
    ],
    [
      c("phone"),
      patient.phone ? (
        <a
          href={`tel:${patient.phone.replace(/[^\d+]/g, "")}`}
          className="text-accent underline underline-offset-4"
        >
          {patient.phone}
        </a>
      ) : null,
    ],
    [
      c("email"),
      patient.email ? (
        <a href={`mailto:${patient.email}`} className="text-accent underline underline-offset-4">
          {patient.email}
        </a>
      ) : null,
    ],
    [t("preferredChannel"), channels(patient.preferredChannel)],
    [t("language"), patient.preferredLocale === "en" ? "English" : "Español"],
    [t("address"), [patient.address, patient.postalCode, patient.city].filter(Boolean).join(", ") || null],
    [t("source"), sources(patient.source) + (patient.campaign ? ` · ${patient.campaign}` : "")],
  ];
  if (patient.referrer) facts.push([t("referrer"), personLink(patient.referrer)]);
  if (patient.guarantor) facts.push([t("guarantor"), personLink(patient.guarantor)]);
  facts.push([
    t("insurer"),
    patient.insurer ? `${patient.insurer.name} · ${patient.insurer.planName}` : t("noInsurer"),
  ]);
  if (patient.policyNumber) facts.push([t("policyNumber"), patient.policyNumber]);
  if (patient.pmsPatientId) facts.push([patient.pmsSystem ?? t("pmsPatientId"), patient.pmsPatientId]);
  if (patient.noShowCount > 0) facts.push([t("missedVisits"), patient.noShowCount]);
  return (
    <>
      <PageHeader
        title={fullName(patient)}
        back={<BackLink href="/patients" label={nav("patients")} />}
        badge={
          <>
            {patient.status !== "active" ? <Badge tone="outline">{statuses(patient.status)}</Badge> : null}
            {patient.tags.map((tag) => (
              <Badge key={tag}>{tag}</Badge>
            ))}
          </>
        }
      >
        {canWrite ? (
          <Button asChild>
            <Link href={`/patients/${id}/edit`}>
              <Pencil aria-hidden /> {c("edit")}
            </Link>
          </Button>
        ) : null}
        {can(ctx, "plans:write") ? (
          <Button asChild>
            <Link href={`/plans/new?patient=${id}`}>
              <Plus aria-hidden /> {t("newPlan")}
            </Link>
          </Button>
        ) : null}
        {can(ctx, "agenda:write") ? (
          <Button asChild variant="primary">
            <Link href={`/agenda/new?patient=${id}`}>
              <CalendarPlus aria-hidden /> {t("bookVisit")}
            </Link>
          </Button>
        ) : null}
      </PageHeader>
      {patient.safetyAlert ? (
        <div className="mb-5">
          <Notice tone="warning">
            <span className="flex items-center gap-2.5 font-medium">
              <TriangleAlert className="size-5 shrink-0" aria-hidden /> {patient.safetyAlert}
            </span>
          </Notice>
        </div>
      ) : null}
      <LinkTabs
        label={t("record")}
        tabs={available.map((name) => ({
          href: `/patients/${id}?tab=${name}`,
          label: t(`tabs.${name}`),
          active: tab === name,
        }))}
      />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          {tab === "history" ? <History ctx={ctx} id={id} page={pageSchema.parse(search.page)} /> : null}
          {tab === "plans" ? <Plans ctx={ctx} id={id} /> : null}
          {tab === "visits" ? <Visits ctx={ctx} id={id} /> : null}
          {tab === "clinical" ? <Clinical ctx={ctx} id={id} /> : null}
          {tab === "privacy" ? (
            <Privacy ctx={ctx} id={id} name={fullName(patient)} archived={patient.status === "archived"} />
          ) : null}
        </div>
        <div className="space-y-5">
          <Panel title={t("details")}>
            <Facts items={facts} />
          </Panel>
          <Panel
            title={nav("recall")}
            actions={can(ctx, "recall:write") ? <RecallDialog patientId={id} /> : null}
          >
            {recall.length === 0 ? <p className="text-muted">{t("recallNone")}</p> : null}
            <ul className="divide-y divide-rule">
              {recall.map((row) => (
                <li key={row.id} className="flex items-baseline justify-between gap-3 py-2.5">
                  <span>
                    <span className="block">{recallTypes(row.type)}</span>
                    <span className="block text-sm text-muted">
                      {t("everyMonths", { count: row.intervalMonths })}
                    </span>
                  </span>
                  <span className="text-right">
                    <span
                      className={
                        row.isActive && row.dueOn < day ? "block font-medium text-negative" : "block"
                      }
                    >
                      {row.isActive ? format.day(row.dueOn) : t("paused")}
                    </span>
                    {can(ctx, "recall:write") ? <RecallDialog patientId={id} initial={row} /> : null}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
          {can(ctx, "tasks:read") ? (
            <Panel
              title={tasksT("openTitle")}
              actions={
                can(ctx, "tasks:write") ? (
                  <NewTask staff={staff} me={ctx.actor.userId!} today={day} subject={{ patientId: id }} />
                ) : null
              }
            >
              {tasks.length === 0 ? <p className="text-muted">{tasksT("openNone")}</p> : null}
              <ul className="-ml-2">
                {tasks.map(({ task }) => (
                  <li key={task.id} className="flex items-center gap-1">
                    {can(ctx, "tasks:write") ? <TaskCheck id={task.id} title={task.title} /> : null}
                    <span className="min-w-0 flex-1">{task.title}</span>
                    <span className="text-sm whitespace-nowrap text-muted">
                      {format.relativeDay(task.dueOn)}
                    </span>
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

async function History({ ctx, id, page }: { ctx: Ctx; id: string; page: number }) {
  const [t, format, { items, hasMore }] = await Promise.all([
    getTranslations("timeline"),
    formatters(ctx),
    timeline(ctx, { patientId: id }, page),
  ]);
  const kinds: NoteKind[] = NOTE_KINDS.filter((kind) => can(ctx, `notes:${kind}:write`));
  const link = (target: number) => `/patients/${id}?tab=history&page=${target}`;
  return (
    <Panel title={t("title")}>
      {kinds.length > 0 ? (
        <div className="mb-7">
          <NoteForm patientId={id} kinds={kinds} />
        </div>
      ) : null}
      <TimelineList
        items={items}
        format={format}
        olderHref={hasMore ? link(page + 1) : undefined}
        newerHref={page > 1 ? link(page - 1) : undefined}
      />
    </Panel>
  );
}

async function Plans({ ctx, id }: { ctx: Ctx; id: string }) {
  const [t, format, plans] = await Promise.all([
    getTranslations("patients"),
    formatters(ctx),
    patientPlans(ctx, id),
  ]);
  if (plans.length === 0) {
    return (
      <EmptyState
        title={t("plansNoneTitle")}
        action={
          can(ctx, "plans:write") ? (
            <Button asChild variant="primary">
              <Link href={`/plans/new?patient=${id}`}>{t("newPlan")}</Link>
            </Button>
          ) : undefined
        }
      >
        {t("plansNoneBody")}
      </EmptyState>
    );
  }
  return (
    <Panel flush>
      <ul className="divide-y divide-rule">
        {plans.map(({ plan, dentist }) => (
          <li key={plan.id}>
            <Link
              href={`/plans/${plan.id}`}
              className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4 hover:bg-raised"
            >
              <span className="min-w-0">
                <span className="block font-medium">{plan.title}</span>
                <span className="block text-sm text-muted">
                  {planRef(plan.number)} · {dentist} · {format.date(plan.createdAt)}
                </span>
              </span>
              <span className="flex items-center gap-4">
                {can(ctx, "money:read") ? (
                  <span className="font-medium">{format.money(plan.acceptedCents ?? plan.totalCents)}</span>
                ) : null}
                <PlanStageBadge stage={plan.stage} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

async function Visits({ ctx, id }: { ctx: Ctx; id: string }) {
  const [t, types, c, format, visits] = await Promise.all([
    getTranslations("patients"),
    getTranslations("enums.appointmentType"),
    getTranslations("common"),
    formatters(ctx),
    patientAppointments(ctx, id),
  ]);
  if (visits.length === 0) return <EmptyState title={t("visitsNoneTitle")}>{t("visitsNoneBody")}</EmptyState>;
  return (
    <Panel flush>
      <Table label={t("tabs.visits")}>
        <thead>
          <tr>
            <Th>{c("date")}</Th>
            <Th>{t("visitType")}</Th>
            <Th>{t("professional")}</Th>
            <Th>{c("status")}</Th>
          </tr>
        </thead>
        <tbody>
          {visits.map(({ appointment, professional, procedure }) => (
            <Tr key={appointment.id}>
              <Td className="whitespace-nowrap">
                <Link
                  href={`/agenda/${appointment.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {format.dateTime(appointment.startsAt)}
                </Link>
              </Td>
              <Td>{procedure ? format.procedure(procedure) : types(appointment.type)}</Td>
              <Td>{professional.name}</Td>
              <Td>
                <VisitStatusBadge status={appointment.status} />
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}

async function Clinical({ ctx, id }: { ctx: Ctx; id: string }) {
  const [t, timelineT, format, notes] = await Promise.all([
    getTranslations("patients"),
    getTranslations("timeline"),
    formatters(ctx),
    patientNotes(ctx, id, "clinical"),
  ]);
  return (
    <Panel title={t("tabs.clinical")} description={t("clinicalAudited")}>
      {can(ctx, "notes:clinical:write") ? (
        <div className="mb-7">
          <NoteForm patientId={id} kinds={["clinical"]} />
        </div>
      ) : null}
      {notes.length === 0 ? <p className="text-muted">{t("clinicalNone")}</p> : null}
      <ul className="space-y-5">
        {notes.map(({ note, author }) => (
          <li key={note.id}>
            <p className="max-w-prose break-words whitespace-pre-wrap">{note.body}</p>
            <p className="mt-1 text-sm text-muted">
              {format.dateTime(note.createdAt)} · {author}
              {note.isSubjective ? ` · ${timelineT("subjective")}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

async function Privacy({
  ctx,
  id,
  name,
  archived,
}: {
  ctx: Ctx;
  id: string;
  name: string;
  archived: boolean;
}) {
  const [t, kinds, channels, format, consents] = await Promise.all([
    getTranslations("patients"),
    getTranslations("enums.consentKind"),
    getTranslations("enums.channel"),
    formatters(ctx),
    patientConsents(ctx, id),
  ]);
  const canWrite = can(ctx, "consents:write");
  return (
    <div className="space-y-5">
      <Panel title={t("consents")} description={t("consentsHint")}>
        <ul className="divide-y divide-rule">
          {CONSENT_ORDER.map((kind) => {
            const last = consents.history.find((row) => row.consent.kind === kind);
            return (
              <ConsentRow
                key={kind}
                patientId={id}
                kind={kind}
                granted={consents.current[kind]}
                since={last ? format.date(last.consent.recordedAt) : null}
                canWrite={canWrite}
              />
            );
          })}
        </ul>
      </Panel>
      {consents.history.length > 0 ? (
        <Panel title={t("consentHistory")} description={t("consentHistoryHint")}>
          <ul className="space-y-4">
            {consents.history.map(({ consent, recordedBy }) => (
              <li key={consent.id}>
                <p className="flex flex-wrap items-center gap-2">
                  <Badge tone={consent.granted ? "positive" : "outline"}>
                    {consent.granted ? t("granted") : t("withdrawn")}
                  </Badge>{" "}
                  {kinds(consent.kind)}
                </p>
                <p className="mt-1 max-w-prose text-muted">“{consent.wording}”</p>
                <p className="text-sm text-muted">
                  {format.dateTime(consent.recordedAt)} · {channels(consent.channel)} · {recordedBy}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      {can(ctx, "patients:export") || can(ctx, "audit:read") ? (
        <Panel title={t("rights")} description={t("rightsHint")}>
          <div className="flex flex-wrap gap-2">
            {can(ctx, "patients:export") ? (
              <Button asChild>
                <a href={`/api/patients/${id}/export`} download>
                  <FileDown aria-hidden /> {t("export")}
                </a>
              </Button>
            ) : null}
            {can(ctx, "audit:read") ? (
              <Button asChild>
                <Link href={`/audit/patient/${id}`}>{t("whoAccessed")}</Link>
              </Button>
            ) : null}
          </div>
        </Panel>
      ) : null}
      {can(ctx, "patients:write") ? (
        <Panel
          title={archived ? t("restoreTitle") : t("archive")}
          description={archived ? t("restoreHint") : t("archiveHint")}
        >
          <ArchivePatient id={id} name={name} archived={archived} />
        </Panel>
      ) : null}
    </div>
  );
}
