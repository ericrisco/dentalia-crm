import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { BackLink } from "@/components/app/back-link";
import { BookingForm } from "@/components/app/booking-form";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { APPOINTMENT_TYPES, type AppointmentType } from "@/lib/domain";
import { fullName } from "@/lib/format";
import { isDay, today } from "@/lib/time";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { bookingOptions } from "@/server/modules/booking-options";
import { findLead } from "@/server/modules/leads";
import { findPatient } from "@/server/modules/patients";
import { findPlan } from "@/server/modules/plans";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("agenda"))("book") };
}

const params = z.object({
  date: z.string().refine(isDay).optional().catch(undefined),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .catch(undefined),
  chair: z.uuid().optional().catch(undefined),
  professional: z.uuid().optional().catch(undefined),
  patient: z.uuid().optional().catch(undefined),
  lead: z.uuid().optional().catch(undefined),
  plan: z.uuid().optional().catch(undefined),
  type: z.enum(APPOINTMENT_TYPES).optional().catch(undefined),
});

export default async function NewVisitPage({ searchParams }: PageProps<"/agenda/new">) {
  const ctx = await requirePage("agenda:write");
  const search = params.parse(await searchParams);
  const day = today(ctx.clinic.timezone, ctx.now());
  const [t, nav, options, patient, lead, plan] = await Promise.all([
    getTranslations("agenda"),
    getTranslations("nav"),
    bookingOptions(ctx),
    search.patient ? orNotFound(findPatient(ctx, search.patient)) : null,
    search.lead && can(ctx, "leads:read") ? orNotFound(findLead(ctx, search.lead)) : null,
    search.plan ? orNotFound(findPlan(ctx, search.plan)) : null,
  ]);
  const ready = options.chairs.length > 0 && options.professionals.length > 0;
  const type: AppointmentType = search.type ?? (lead ? "first_visit_free" : "treatment");
  const professionals = options.professionals.toSorted(
    (a, b) => Number(a.hygieneOnly) - Number(b.hygieneOnly),
  );
  const professionalId =
    search.professional ??
    plan?.dentistId ??
    (type === "recall" ? options.professionals.find((user) => user.hygieneOnly)?.id : undefined) ??
    professionals[0]?.id ??
    "";
  return (
    <div className="max-w-2xl">
      <PageHeader title={t("book")} back={<BackLink href="/agenda" label={nav("agenda")} />} />
      {ready ? (
        <BookingForm
          {...options}
          today={day}
          firstVisitMaxDays={ctx.clinic.firstVisitMaxDays}
          initial={{
            day: search.date && search.date >= day ? search.date : day,
            time: search.time ?? "",
            chairId: search.chair ?? options.chairs[0]!.id,
            professionalId,
            type,
          }}
          patient={patient ? { id: patient.id, name: fullName(patient) } : null}
          lead={lead}
          planId={plan?.id}
        />
      ) : (
        <EmptyState title={t("noColumnsTitle")}>{t("noColumnsBody")}</EmptyState>
      )}
    </div>
  );
}
