import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/app/back-link";
import { PatientForm } from "@/components/app/patient-form";
import { PageHeader } from "@/components/ui/layout";
import { requirePage } from "@/server/auth/current";
import { listInsurers } from "@/server/modules/catalogue";
import { createPatientAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("patients"))("new") };
}

export default async function NewPatientPage() {
  const ctx = await requirePage("patients:write");
  const [t, nav, insurers] = await Promise.all([
    getTranslations("patients"),
    getTranslations("nav"),
    listInsurers(ctx),
  ]);
  return (
    <>
      <PageHeader
        title={t("new")}
        subtitle={t("newHint")}
        back={<BackLink href="/patients" label={nav("patients")} />}
      />
      <PatientForm
        action={createPatientAction}
        insurers={insurers.map((row) => ({ id: row.id, label: `${row.name} · ${row.planName}` }))}
        submit={t("createAction")}
      />
    </>
  );
}
