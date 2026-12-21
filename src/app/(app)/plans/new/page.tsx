import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/app/back-link";
import { PatientPicker } from "@/components/app/patient-picker";
import { ActionForm, FormFooter, SelectField, SubmitButton, TextField } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { fullName } from "@/lib/format";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { listProfessionals } from "@/server/modules/agenda";
import { findPatient } from "@/server/modules/patients";
import { staffOptions } from "@/server/modules/users";
import { createPlanAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("plans"))("new") };
}

export default async function NewPlanPage({ searchParams }: PageProps<"/plans/new">) {
  const ctx = await requirePage("plans:write");
  const { patient: patientId } = await searchParams;
  const patient = typeof patientId === "string" ? await orNotFound(findPatient(ctx, patientId)) : null;
  const [t, nav, c, professionals, staff] = await Promise.all([
    getTranslations("plans"),
    getTranslations("nav"),
    getTranslations("common"),
    listProfessionals(ctx),
    staffOptions(ctx),
  ]);
  const dentists = professionals.filter(
    (user) => user.roles.includes("dentist") || user.roles.includes("external_dentist"),
  );
  const me = dentists.find((user) => user.id === ctx.actor.userId)?.id;
  return (
    <div className="max-w-xl">
      <PageHeader
        title={t("new")}
        subtitle={t("newHint")}
        back={
          patient ? (
            <BackLink href={`/patients/${patient.id}?tab=plans`} label={fullName(patient)} />
          ) : (
            <BackLink href="/patients" label={nav("patients")} />
          )
        }
      />
      <ActionForm action={createPlanAction}>
        <PatientPicker
          name="patientId"
          label={t("patient")}
          initial={patient ? { id: patient.id, name: fullName(patient) } : null}
        />
        <TextField
          name="title"
          label={t("title")}
          hint={t("titleHint")}
          maxLength={120}
          autoFocus={Boolean(patient)}
        />
        <SelectField
          name="dentistId"
          label={t("dentist")}
          hint={t("dentistHint")}
          defaultValue={me}
          placeholder={me ? undefined : t("chooseDentist")}
          options={dentists.map((user) => ({ value: user.id, label: user.name }))}
        />
        <SelectField
          name="presenterId"
          label={t("coordinator")}
          optional
          placeholder={c("unassigned")}
          options={staff.map((user) => ({ value: user.id, label: user.name }))}
        />
        <FormFooter>
          <SubmitButton>{t("startAction")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </div>
  );
}
