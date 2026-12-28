import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/app/back-link";
import { ActionForm, FormFooter, FormGrid, SelectField, SubmitButton, TextField } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { LEAD_INTERESTS, LEAD_SOURCES } from "@/lib/domain";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { findLead } from "@/server/modules/leads";
import { updateLeadAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("leads"))("editTitle") };
}

export default async function EditLeadPage({ params }: PageProps<"/leads/[id]/edit">) {
  const ctx = await requirePage("leads:write");
  const { id } = await params;
  const lead = await orNotFound(findLead(ctx, id));
  // A converted lead is corrected in its patient record.
  if (lead.patientId || lead.stage === "converted")
    redirect(lead.patientId && can(ctx, "patients:read") ? `/patients/${lead.patientId}` : `/leads/${id}`);
  const [t, c, sources, interests] = await Promise.all([
    getTranslations("leads"),
    getTranslations("common"),
    getTranslations("enums.leadSource"),
    getTranslations("enums.leadInterest"),
  ]);
  // Only what the form edits: whatever is rendered here reaches the browser.
  return (
    <div className="max-w-2xl">
      <PageHeader title={t("editTitle")} back={<BackLink href={`/leads/${id}`} label={lead.name} />} />
      <ActionForm action={updateLeadAction.bind(null, id)}>
        <TextField name="name" label={c("name")} defaultValue={lead.name} maxLength={120} />
        <FormGrid>
          <TextField
            name="phone"
            type="tel"
            label={c("phone")}
            hint={t("phoneOrEmail")}
            optional
            defaultValue={lead.phone ?? ""}
          />
          <TextField name="email" type="email" label={c("email")} optional defaultValue={lead.email ?? ""} />
          <SelectField
            name="source"
            label={t("sourceQuestion")}
            defaultValue={lead.source}
            options={LEAD_SOURCES.map((value) => ({ value, label: sources(value) }))}
          />
          <SelectField
            name="interest"
            label={t("interest")}
            hint={t("interestHint")}
            defaultValue={lead.interest}
            options={LEAD_INTERESTS.map((value) => ({ value, label: interests(value) }))}
          />
          <TextField
            name="campaign"
            label={t("campaign")}
            optional
            maxLength={120}
            defaultValue={lead.campaign ?? ""}
          />
          <SelectField
            name="preferredLocale"
            label={t("language")}
            defaultValue={lead.preferredLocale}
            options={[
              { value: "es-ES", label: "Español" },
              { value: "en", label: "English" },
            ]}
          />
        </FormGrid>
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </div>
  );
}
