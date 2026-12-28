import { Printer } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";
import { BackLink } from "@/components/app/back-link";
import { LinkTabs } from "@/components/app/filters";
import { type EditorCatalogue } from "@/components/app/line-dialog";
import {
  AcceptQuote,
  CancelPayment,
  EditPlan,
  EditSchedule,
  FollowupDate,
  NameDialog,
  PresentQuote,
  RecordPayment,
  RejectQuote,
  RequestFinancing,
} from "@/components/app/plan-dialogs";
import { PlanPhases, toothStates } from "@/components/app/plan-lines";
import { PlanStageBadge, VersionBadge } from "@/components/app/status";
import { ToothArch, type ToothState } from "@/components/app/tooth-arch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/form";
import { Facts, Notice, PageHeader, Panel } from "@/components/ui/layout";
import { type Formatters, formatters } from "@/i18n/format";
import { fullName, planRef } from "@/lib/format";
import { isPrimaryTooth } from "@/lib/fdi";
import { today } from "@/lib/time";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { can, type Ctx } from "@/server/context";
import { listProfessionals } from "@/server/modules/agenda";
import { listProcedures, priceMap, usablePriceLists } from "@/server/modules/catalogue";
import { allowedMoves, getPlan, type PlanDetail } from "@/server/modules/plans";
import { staffOptions } from "@/server/modules/users";
import {
  activateAlternativeAction,
  financingStatusAction,
  movePlanAction,
  newVersionAction,
  perPhaseAction,
  removeAlternativeAction,
} from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("plans"))("plan") };
}

export default async function PlanPage({ params, searchParams }: PageProps<"/plans/[id]">) {
  const ctx = await requirePage("plans:read");
  const { id } = await params;
  const search = await searchParams;
  const detail = await orNotFound(getPlan(ctx, id, Number(search.version) || undefined));
  const { plan, versions, version, patient, dentist, presenter } = detail;
  const [t, c, enums, format, staff, professionals] = await Promise.all([
    getTranslations("plans"),
    getTranslations("common"),
    getTranslations("enums"),
    formatters(ctx),
    staffOptions(ctx),
    listProfessionals(ctx),
  ]);
  const alternative =
    version.alternatives.find((a) => a.label === search.option) ??
    version.alternatives.find((a) => a.isActive) ??
    version.alternatives[0]!;
  const day = today(ctx.clinic.timezone, ctx.now());
  const showMoney = can(ctx, "money:read");
  const commercial = can(ctx, "plans:commercial");
  const canWrite = can(ctx, "plans:write");
  const isLatest = version.id === versions[0]!.id;
  const drafting = version.status === "draft" && canWrite;
  const presented = versions.find((row) => row.status === "presented");
  const inForce = versions.find((row) => row.status === "accepted")?.id === version.id;
  const editor = drafting ? await editorCatalogue(ctx, patient.insurerId) : null;
  const moves = commercial ? allowedMoves(plan.stage) : [];
  const teeth = toothStates(alternative);
  const link = (params: { version?: number; option?: string }) =>
    `/plans/${id}?version=${params.version ?? version.version}${params.option ? `&option=${params.option}` : ""}`;
  const dentists = professionals.filter(
    (user) => user.roles.includes("dentist") || user.roles.includes("external_dentist"),
  );
  const expired =
    presented?.validUntil &&
    presented.validUntil < day &&
    (plan.stage === "presented" || plan.stage === "negotiation");
  const patientLines = (alt: (typeof version.alternatives)[number]) =>
    alt.phases.flatMap((phase) => phase.lines);
  return (
    <>
      <PageHeader
        title={plan.title}
        badge={<PlanStageBadge stage={plan.stage} />}
        subtitle={`${planRef(plan.number)} · ${fullName(patient)}`}
        back={<BackLink href={`/patients/${patient.id}?tab=plans`} label={fullName(patient)} />}
      >
        {showMoney ? (
          <Button asChild>
            <Link href={`/quote/${id}?version=${version.version}`} target="_blank">
              <Printer aria-hidden /> {t("print")}
            </Link>
          </Button>
        ) : null}
        {drafting ? (
          <EditPlan
            planId={id}
            values={{ ...plan, validUntil: version.validUntil, paymentTerms: version.paymentTerms }}
            dentists={dentists}
            staff={staff}
          />
        ) : null}
        {canWrite && isLatest && version.status !== "draft" && plan.stage !== "finished" ? (
          <ActionButton action={newVersionAction.bind(null, id)}>{t("newVersion")}</ActionButton>
        ) : null}
        {moves.includes("rejected") ? (
          <RejectQuote planId={id} trigger={<Button>{t("reject")}</Button>} />
        ) : null}
        {moves.includes("expired") && expired ? (
          <Move id={id} stage="expired" label={t("markExpired")} done={t("moved")} />
        ) : null}
        {moves.includes("negotiation") && plan.stage !== "presented" ? (
          <Move id={id} stage="negotiation" label={t("reopen")} done={t("moved")} />
        ) : null}
        {moves.includes("finished") ? (
          <Move id={id} stage="finished" label={t("finish")} done={t("finished")} primary />
        ) : null}
        {version.status === "draft" && commercial ? (
          <PresentQuote
            planId={id}
            amount={format.money(version.alternatives.find((a) => a.isActive)?.totals.patientCents ?? 0)}
            presenterId={plan.presenterId ?? ctx.actor.userId!}
            staff={staff}
          />
        ) : null}
        {version.status === "presented" && commercial ? (
          <AcceptQuote
            planId={id}
            currency={ctx.clinic.currency}
            patientName={fullName(patient)}
            alternatives={version.alternatives.map((alt) => ({
              id: alt.id,
              label: alt.label,
              title: alt.title,
              isActive: alt.isActive,
              lines: patientLines(alt).map((line) => ({
                id: line.id,
                name: `${format.procedure(line)}${line.tooth ? ` (${line.tooth})` : ""}`,
                cents: line.totalCents,
              })),
            }))}
            trigger={<Button variant="primary">{t("accept")}</Button>}
          />
        ) : null}
      </PageHeader>
      {plan.stage === "rejected" && plan.lostReason ? (
        <div className="mb-5">
          <Notice tone="neutral">
            {t("lostBecause", { reason: enums(`planLostReason.${plan.lostReason}`) })} {plan.lostNote}
          </Notice>
        </div>
      ) : null}
      {expired ? (
        <div className="mb-5">
          <Notice tone="warning">{t("validityPassed", { date: format.day(presented.validUntil) })}</Notice>
        </div>
      ) : null}
      {versions.length > 1 ? (
        <LinkTabs
          label={t("versions")}
          tabs={versions.map((row) => ({
            href: link({ version: row.version }),
            label: `${t("versionNumber", { number: row.version })} · ${enums(`versionStatus.${row.status}`).toLowerCase()}`,
            active: row.id === version.id,
          }))}
        />
      ) : null}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <Panel>
            <div className="mb-5 flex flex-wrap items-center gap-2">
              {version.alternatives.length > 1 ? (
                <nav aria-label={t("alternatives")} className="flex flex-wrap gap-2">
                  {version.alternatives.map((alt) => (
                    <Link
                      key={alt.id}
                      href={link({ option: alt.label })}
                      scroll={false}
                      aria-current={alt.id === alternative.id ? "page" : undefined}
                      className={`flex min-h-11 items-center gap-2 rounded-control border px-3.5 py-1.5 ${alt.id === alternative.id ? "border-text font-medium" : "border-border text-muted hover:text-text"}`}
                    >
                      {alt.label}. {alt.title}
                      {showMoney ? (
                        <span className="text-sm text-muted">{format.money(alt.totals.patientCents)}</span>
                      ) : null}
                      {alt.isActive ? (
                        <Badge tone="accent">
                          {version.status === "accepted" ? t("chosen") : t("recommended")}
                        </Badge>
                      ) : null}
                    </Link>
                  ))}
                </nav>
              ) : null}
              {drafting ? (
                <>
                  <NameDialog
                    action="alternative"
                    title={t("addAlternative")}
                    label={t("alternativeName")}
                    hint={t("alternativeHint")}
                    hidden={{ planId: id }}
                    trigger={
                      <Button variant="ghost" size="sm">
                        {t("addAlternative")}
                      </Button>
                    }
                  />
                  {!alternative.isActive ? (
                    <>
                      <ActionButton
                        action={activateAlternativeAction.bind(null, id, alternative.id)}
                        size="sm"
                        variant="ghost"
                        success={c("saved")}
                      >
                        {t("recommendThis")}
                      </ActionButton>
                      <ActionButton
                        action={removeAlternativeAction.bind(null, id, alternative.id)}
                        size="sm"
                        variant="ghost"
                        success={t("removed")}
                      >
                        {t("removeAlternative")}
                      </ActionButton>
                    </>
                  ) : null}
                </>
              ) : null}
            </div>
            {Object.keys(teeth).length > 0 ? (
              <Teeth teeth={teeth} alternative={alternative} format={format} />
            ) : null}
            <PlanPhases
              planId={id}
              alternative={alternative}
              editor={editor}
              canProgress={inForce && can(ctx, "plans:progress") && plan.stage !== "finished"}
              showMoney={showMoney}
              format={format}
            />
          </Panel>
        </div>
        <div className="space-y-5">
          <Panel title={t("summary")}>
            <Facts
              items={[
                [t("dentist"), dentist?.name],
                [t("coordinator"), presenter?.name ?? c("unassigned")],
                [t("version"), <VersionBadge key="v" status={version.status} />],
                [t("validUntil"), format.day(version.validUntil)],
                ...(plan.presentedAt
                  ? ([[t("presentedOn"), format.date(plan.presentedAt)]] as [string, ReactNode][])
                  : []),
                ...(plan.stage === "presented" || plan.stage === "negotiation"
                  ? ([
                      [
                        t("nextFollowup"),
                        <span key="f" className="inline-flex items-baseline gap-3">
                          <span
                            className={
                              !plan.nextFollowupOn || plan.nextFollowupOn < day
                                ? "font-medium text-negative"
                                : ""
                            }
                          >
                            {plan.nextFollowupOn ? format.relativeDay(plan.nextFollowupOn) : t("noFollowup")}
                          </span>
                          {commercial ? <FollowupDate planId={id} value={plan.nextFollowupOn} /> : null}
                        </span>,
                      ],
                      ...(plan.objection
                        ? [[t("objection"), enums(`planLostReason.${plan.objection}`)]]
                        : []),
                      ...(plan.decisionMakerPresent === false
                        ? [[t("decides"), t("decidesSomeoneElse")]]
                        : []),
                    ] as [string, ReactNode][])
                  : []),
              ]}
            />
            {detail.acceptances.map(({ acceptance, recordedBy }) => (
              <p key={acceptance.id} className="mt-3 rounded-card bg-positive-soft px-3 py-2.5 text-positive">
                {t(acceptance.isPartial ? "acceptedPartOn" : "acceptedOn", {
                  date: format.date(acceptance.acceptedAt),
                  signer: acceptance.signerName,
                })}
                <span className="block text-sm">
                  {enums(`evidence.${acceptance.evidence}`)} · {recordedBy}
                </span>
              </p>
            ))}
          </Panel>
          {showMoney && plan.acceptedCents !== null ? (
            <Money ctx={ctx} detail={detail} format={format} day={day} />
          ) : null}
        </div>
      </div>
    </>
  );
}

function Move({
  id,
  stage,
  label,
  done,
  primary,
}: {
  id: string;
  stage: string;
  label: string;
  done: string;
  primary?: boolean;
}) {
  return (
    <ActionButton
      action={movePlanAction.bind(null, id)}
      hidden={{ stage }}
      success={done}
      variant={primary ? "primary" : "secondary"}
    >
      {label}
    </ActionButton>
  );
}

async function editorCatalogue(ctx: Ctx, insurerId: string | null): Promise<EditorCatalogue> {
  const [procedures, lists] = await Promise.all([
    listProcedures(ctx, { activeOnly: true }),
    usablePriceLists(ctx, insurerId),
  ]);
  return {
    procedures: procedures.map(({ id, code, nameEn, nameEs, specialty, unit }) => ({
      id,
      code,
      nameEn,
      nameEs,
      specialty,
      unit,
    })),
    lists: lists.map(({ id, name }) => ({ id, name })),
    prices: await priceMap(
      ctx,
      lists.map((list) => list.id),
    ),
    currency: ctx.clinic.currency,
  };
}

/** The teeth involved, drawn on the arch. The line list below says the same in words. */
async function Teeth({
  teeth,
  alternative,
  format,
}: {
  teeth: Record<number, ToothState>;
  alternative: PlanDetail["version"]["alternatives"][number];
  format: Formatters;
}) {
  const [t, decisions] = await Promise.all([getTranslations("plans"), getTranslations("enums.decision")]);
  const numbers = Object.keys(teeth).map(Number);
  const primary = numbers.some(isPrimaryTooth);
  const lines = alternative.phases.flatMap((phase) => phase.lines).filter((line) => line.tooth !== null);
  const label = t("teethLabel", {
    list: lines.map((line) => `${line.tooth} ${format.procedure(line)}`).join("; "),
  });
  const states = [...new Set(Object.values(teeth))];
  const swatch: Record<ToothState, string> = {
    pending: "bg-accent-soft border border-accent",
    accepted: "bg-accent",
    declined: "bg-active",
    done: "bg-primary",
  };
  return (
    <figure className="mb-6">
      <ToothArch highlight={teeth} label={label} primary={primary} className="mx-auto w-full max-w-2xl" />
      <figcaption className="mt-1 flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm text-muted">
        {states.map((state) => (
          <span key={state} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`size-3 rounded-[3px] ${swatch[state]}`} />{" "}
            {state === "done" ? t("lineDone") : decisions(state)}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

async function Money({
  ctx,
  detail,
  format,
  day,
}: {
  ctx: Ctx;
  detail: PlanDetail;
  format: Formatters;
  day: string;
}) {
  const { plan, paidCents, doneCents, schedule, payments, financing } = detail;
  const [t, methods, statuses] = await Promise.all([
    getTranslations("plans"),
    getTranslations("enums.paymentMethod"),
    getTranslations("enums.financingStatus"),
  ]);
  const accepted = plan.acceptedCents ?? 0;
  const pending = Math.max(0, accepted - paidCents);
  const commercial = can(ctx, "plans:commercial");
  const ahead = paidCents - doneCents;
  const share = (cents: number) => `${accepted ? Math.min(100, (cents / accepted) * 100) : 0}%`;
  return (
    <>
      <Panel
        title={t("money")}
        actions={
          can(ctx, "payments:write") && pending > 0 ? (
            <RecordPayment planId={plan.id} today={day} pending={pending} />
          ) : null
        }
      >
        <p className="text-2xl font-semibold">{format.money(accepted)}</p>
        <p className="mb-4 text-sm text-muted">
          {accepted < plan.totalCents
            ? t("acceptedOf", { total: format.money(plan.totalCents) })
            : t("acceptedAll")}
        </p>
        {[
          [t("workDone"), doneCents, "bg-primary"],
          [t("paid"), paidCents, "bg-accent"],
        ].map(([label, cents, tone]) => (
          <div key={String(label)} className="mb-3">
            <p className="mb-1 flex justify-between">
              <span className="text-muted">{label}</span> <span>{format.money(Number(cents))}</span>
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-active">
              <div className={`h-full rounded-full ${tone}`} style={{ width: share(Number(cents)) }} />
            </div>
          </div>
        ))}
        {ahead > 0 ? <Notice tone="warning">{t("paidAhead", { amount: format.money(ahead) })}</Notice> : null}
        {payments.length > 0 ? (
          <ul className="mt-3 divide-y divide-rule border-t border-rule">
            {payments.map((payment) => (
              <li key={payment.id} className="flex justify-between gap-3 py-2">
                <span className="min-w-0 break-words">
                  {format.day(payment.receivedOn)}{" "}
                  <span className="text-muted">· {methods(payment.method)}</span>
                  {payment.note ? <span className="block text-sm text-muted">{payment.note}</span> : null}
                  {payment.cancelledAt ? (
                    <span className="block text-sm text-muted">
                      {t("cancelledBy", {
                        name: payment.cancelledByName ?? "–",
                        date: format.date(payment.cancelledAt),
                        reason: payment.cancelReason ?? "",
                      })}
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {payment.cancelledAt ? (
                    <s className="text-muted">
                      <span className="sr-only">{t("paymentCancelledTag")} </span>
                      {format.money(payment.amountCents)}
                    </s>
                  ) : (
                    <span>{format.money(payment.amountCents)}</span>
                  )}
                  {can(ctx, "payments:write") && !payment.cancelledAt ? (
                    <CancelPayment
                      paymentId={payment.id}
                      date={format.day(payment.receivedOn)}
                      method={methods(payment.method)}
                      amount={format.money(payment.amountCents)}
                    />
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-3 text-sm text-muted">{t("notInvoice")}</p>
      </Panel>
      <Panel
        title={t("schedule")}
        actions={
          commercial ? (
            <EditSchedule
              planId={plan.id}
              items={schedule}
              accepted={accepted}
              currency={ctx.clinic.currency}
              today={day}
            />
          ) : null
        }
      >
        {schedule.length === 0 ? (
          <div className="space-y-3">
            <p className="text-muted">{t("scheduleNone")}</p>
            {commercial ? (
              <ActionButton
                action={perPhaseAction.bind(null, plan.id)}
                size="sm"
                variant="primary"
                success={t("scheduleSaved")}
              >
                {t("schedulePerPhase")}
              </ActionButton>
            ) : null}
          </div>
        ) : (
          <ul className="divide-y divide-rule">
            {schedule.map((item, index) => {
              const due = schedule.slice(0, index + 1).reduce((sum, row) => sum + row.amountCents, 0);
              const covered = paidCents >= due;
              return (
                <li key={item.id} className="flex justify-between gap-3 py-2">
                  <span>
                    {/^\d+$/.test(item.label) ? t("phaseNumber", { number: item.label }) : item.label}
                    <span
                      className={`block text-sm ${!covered && item.dueOn < day ? "font-medium text-negative" : "text-muted"}`}
                    >
                      {covered ? t("scheduleCovered") : format.day(item.dueOn)}
                    </span>
                  </span>
                  <span>{format.money(item.amountCents)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <Panel
        title={t("financing")}
        actions={commercial && pending > 0 ? <RequestFinancing planId={plan.id} pending={pending} /> : null}
      >
        {financing.length === 0 ? <p className="text-muted">{t("financingNone")}</p> : null}
        <ul className="divide-y divide-rule">
          {financing.map((row) => (
            <li key={row.id} className="space-y-2 py-2.5">
              <div className="flex justify-between gap-3">
                <span>
                  {row.lender}
                  <span className="block text-sm text-muted">
                    {t("financingTerms", { amount: format.money(row.amountCents), months: row.termMonths })}
                  </span>
                </span>
                <Badge
                  tone={
                    row.status === "approved"
                      ? "positive"
                      : row.status === "requested"
                        ? "warning"
                        : "outline"
                  }
                >
                  {statuses(row.status)}
                </Badge>
              </div>
              {row.linkedCredit ? <p className="text-sm text-muted">{t("linkedNote")}</p> : null}
              {commercial && row.status === "requested" ? (
                <div className="flex gap-2">
                  <ActionButton
                    action={financingStatusAction.bind(null, plan.id, row.id)}
                    hidden={{ status: "approved" }}
                    size="sm"
                    success={t("financingSaved")}
                  >
                    {t("financingApprove")}
                  </ActionButton>
                  <ActionButton
                    action={financingStatusAction.bind(null, plan.id, row.id)}
                    hidden={{ status: "refused" }}
                    size="sm"
                    variant="ghost"
                    success={t("financingSaved")}
                  >
                    {t("financingRefuse")}
                  </ActionButton>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
