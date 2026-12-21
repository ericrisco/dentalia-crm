import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/app/back-link";
import { PatientForm } from "@/components/app/patient-form";
import { PageHeader } from "@/components/ui/layout";
import { fullName } from "@/lib/format";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { listInsurers } from "@/server/modules/catalogue";
import { openPatient } from "@/server/modules/patients";
import { updatePatientAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("patients"))("editTitle") };
}

export default async function EditPatientPage({ params }: PageProps<"/patients/[id]/edit">) {
  const ctx = await requirePage("patients:write");
  const { id } = await params;
  const patient = await orNotFound(openPatient(ctx, id));
  const [t, c, insurers] = await Promise.all([
    getTranslations("patients"),
    getTranslations("common"),
    listInsurers(ctx),
  ]);
  const link = (person: { id: string; firstName: string; lastName: string } | null) =>
    person ? { id: person.id, name: fullName(person) } : null;
  // The form gets what it edits and nothing else: whatever is passed here reaches the browser.
  const { clinicId: _c, nationalIdHash: _h, phoneNormalized: _p, createdBy: _b, ...values } = patient;
  return (
    <>
      <PageHeader
        title={t("editTitle")}
        back={<BackLink href={`/patients/${id}`} label={fullName(patient)} />}
      />
      <PatientForm
        action={updatePatientAction.bind(null, id)}
        values={{ ...values, referrer: link(patient.referrer), guarantor: link(patient.guarantor) }}
        insurers={insurers.map((row) => ({ id: row.id, label: `${row.name} · ${row.planName}` }))}
        submit={c("save")}
      />
    </>
  );
}
