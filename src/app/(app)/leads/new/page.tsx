import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PatientPicker } from "@/components/app/patient-picker";
import {
  ActionForm,
  CheckboxField,
  FormFooter,
  FormGrid,
  SelectField,
  SubmitButton,
  TextareaField,
  TextField,
} from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { LEAD_INTERESTS, LEAD_SOURCES } from "@/lib/domain";
import { requirePage } from "@/server/auth/current";
import { staffOptions } from "@/server/modules/users";
import { createLeadAction } from "../actions";
import { BackLink } from "@/components/app/back-link";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("leads"))("new") };
}

export default async function NewLeadPage() {
  const ctx = await requirePage("leads:write");
  const [t, c, nav, sources, interests, staff] = await Promise.all([
    getTranslations("leads"),
    getTranslations("common"),
    getTranslations("nav"),
    getTranslations("enums.leadSource"),
    getTranslations("enums.leadInterest"),
    staffOptions(ctx),
  ]);
  return (
    <div className="max-w-2xl">
      <PageHeader
        title={t("new")}
        subtitle={t("newHint")}
        back={<BackLink href="/leads" label={nav("leads")} />}
      />
      <ActionForm action={createLeadAction}>
        <TextField name="name" label={c("name")} autoFocus maxLength={120} />
        <FormGrid>
          <TextField name="phone" type="tel" label={c("phone")} hint={t("phoneOrEmail")} optional />
          <TextField name="email" type="email" label={c("email")} optional />
          <SelectField
            name="source"
            label={t("sourceQuestion")}
            placeholder={t("chooseSource")}
            options={LEAD_SOURCES.map((value) => ({ value, label: sources(value) }))}
          />
          <SelectField
            name="interest"
            label={t("interest")}
            hint={t("interestHint")}
            options={LEAD_INTERESTS.map((value) => ({ value, label: interests(value) }))}
          />
          <TextField name="campaign" label={t("campaign")} optional maxLength={120} />
          <SelectField
            name="ownerId"
            label={t("owner")}
            optional
            placeholder={c("unassigned")}
            defaultValue={ctx.actor.userId!}
            options={staff.map((user) => ({ value: user.id, label: user.name }))}
          />
        </FormGrid>
        <PatientPicker name="referrerPatientId" label={t("referrer")} optional />
        <TextareaField
          name="message"
          label={t("message")}
          hint={t("messageHint")}
          optional
          maxLength={2000}
        />
        <CheckboxField
          name="marketingConsent"
          label={t("marketingConsent")}
          hint={t("marketingConsentHint")}
        />
        <FormFooter>
          <SubmitButton>{t("createAction")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </div>
  );
}
