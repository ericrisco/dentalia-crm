import { TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";
import { BackLink } from "@/components/app/back-link";
import { BookingForm } from "@/components/app/booking-form";
import { CancelVisit } from "@/components/app/cancel-visit";
import { visitName } from "@/components/app/chair-day";
import { RebookOffer } from "@/components/app/rebook-offer";
import { VisitStatusBadge } from "@/components/app/status";
import { ActionButton } from "@/components/ui/form";
import { Facts, Notice, PageHeader, Panel } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { type AppointmentStatus } from "@/lib/domain";
import { dayOf, timeOf, today } from "@/lib/time";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { getAppointment, nextStatuses, rebookCall, rebookCallOffer } from "@/server/modules/agenda";
import { bookingOptions } from "@/server/modules/booking-options";
import { cancelVisitAction, visitStatusAction } from "../actions";

const isCancel = (status: AppointmentStatus): status is "cancelled" | "late_cancelled" =>
  status === "cancelled" || status === "late_cancelled";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("agenda"))("visit") };
}

export default async function VisitPage({ params, searchParams }: PageProps<"/agenda/[id]">) {
  const ctx = await requirePage("agenda:read");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const item = await orNotFound(getAppointment(ctx, id));
  const { appointment, patient, lead, professional, chair, procedure } = item;
  const { timezone } = ctx.clinic;
  const [t, nav, c, types, statuses, reasons, dayParts, format] = await Promise.all([
    getTranslations("agenda"),
    getTranslations("nav"),
    getTranslations("common"),
    getTranslations("enums.appointmentType"),
    getTranslations("enums.appointmentStatus"),
    getTranslations("enums.cancelReason"),
    getTranslations("enums.dayPart"),
    formatters(ctx),
  ]);
  const day = dayOf(appointment.startsAt, timezone);
  const now = today(timezone, ctx.now());
  const minutes = (appointment.endsAt.getTime() - appointment.startsAt.getTime()) / 60_000;
  const canWrite = can(ctx, "agenda:write");
  const past = day <= now;
  const next = canWrite
    ? nextStatuses(appointment.status).filter(
        (status) => past || (status !== "attended" && status !== "no_show"),
      )
    : [];
  const cancels = next.filter(isCancel);
  const movable = canWrite && (appointment.status === "booked" || appointment.status === "confirmed");
  const who = appointment.patientId
    ? { href: `/patients/${appointment.patientId}`, allowed: can(ctx, "patients:read") }
    : { href: `/leads/${appointment.leadId}`, allowed: can(ctx, "leads:read") };
  const phone = patient?.phone ?? lead?.phone;
  // Only right after a cancel made here: visits cancelled earlier never ask.
  const justCancelled =
    query.cancelled === "1" &&
    (appointment.status === "cancelled" || appointment.status === "late_cancelled");
  const call = justCancelled && can(ctx, "tasks:read") ? await rebookCall(ctx, id) : null;
  const offerCall = justCancelled && !call && (await rebookCallOffer(ctx, appointment));
  const facts: [ReactNode, ReactNode][] = [
    [
      t("patient"),
      who.allowed ? (
        <Link key="w" href={who.href} className="text-accent underline underline-offset-4">
          {visitName(item)}
        </Link>
      ) : (
        visitName(item)
      ),
    ],
    [
      c("phone"),
      phone ? (
        <a
          key="p"
          href={`tel:${phone.replace(/[^\d+]/g, "")}`}
          className="text-accent underline underline-offset-4"
        >
          {phone}
        </a>
      ) : null,
    ],
    [t("procedure"), procedure ? format.procedure(procedure) : null],
    [t("professional"), professional.name],
    [t("chair"), chair.name],
    [t("duration"), c("minutes", { count: minutes })],
    [t("bookedOn"), format.date(appointment.bookedAt)],
  ];
  if (appointment.planId)
    facts.push([
      t("plan"),
      <Link
        key="pl"
        href={`/plans/${appointment.planId}`}
        className="text-accent underline underline-offset-4"
      >
        {t("openPlan")}
      </Link>,
    ]);
  if (patient && patient.noShowCount > 0) facts.push([t("missed"), patient.noShowCount]);
  if (appointment.cancelReason) facts.push([t("cancelReason"), reasons(appointment.cancelReason)]);
  if (appointment.preferredDayPart) facts.push([t("dayPart"), dayParts(appointment.preferredDayPart)]);
  if (appointment.note) facts.push([c("note"), appointment.note]);
  return (
    <>
      <PageHeader
        title={visitName(item)}
        titleId="visit-title"
        badge={<VisitStatusBadge status={appointment.status} />}
        subtitle={`${types(appointment.type)} · ${format.day(day, "long")}, ${format.time(appointment.startsAt)}`}
        back={<BackLink href={`/agenda?date=${day}`} label={nav("agenda")} />}
      >
        {cancels.length > 0 ? (
          <CancelVisit statuses={cancels.toReversed()} action={cancelVisitAction.bind(null, id)} />
        ) : null}
        {next
          .filter((status) => !isCancel(status))
          .toReversed()
          .map((status) => (
            <ActionButton
              key={status}
              action={visitStatusAction.bind(null, id)}
              hidden={{ status }}
              success={t("statusSaved", { status: statuses(status).toLowerCase() })}
              variant={status === (past ? "attended" : "confirmed") ? "primary" : "secondary"}
            >
              {t(`actions.${status}`)}
            </ActionButton>
          ))}
      </PageHeader>
      {/* Always there, so the offer outlives the renders after "Leave a call", which no longer carry the flag. */}
      <div className="mb-5 empty:hidden">
        <RebookOffer
          id={id}
          question={t("rebookCall.offer")}
          call={call?.dueOn ?? null}
          offered={Boolean(call || offerCall)}
          titleId="visit-title"
        />
      </div>
      {patient?.safetyAlert ? (
        <div className="mb-5">
          <Notice>
            <span className="flex items-center gap-2.5 font-medium">
              <TriangleAlert className="size-5 shrink-0" aria-hidden /> {patient.safetyAlert}
            </span>
          </Notice>
        </div>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Panel title={t("details")}>
          <Facts items={facts} />
        </Panel>
        {movable ? (
          <Panel title={t("move")} description={t("moveHint")}>
            <BookingForm
              {...await bookingOptions(ctx)}
              today={now}
              firstVisitMaxDays={ctx.clinic.firstVisitMaxDays}
              initial={{
                day,
                time: timeOf(appointment.startsAt, timezone),
                chairId: chair.id,
                professionalId: professional.id,
                type: appointment.type,
                procedureId: appointment.procedureId ?? undefined,
                minutes,
              }}
              moving={{ id, done: t("movedDone") }}
            />
          </Panel>
        ) : null}
      </div>
    </>
  );
}
