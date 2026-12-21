"use client";

import { useTranslations } from "next-intl";
import { type ReactNode } from "react";
import { CHANNELS, LEAD_SOURCES } from "@/lib/domain";
import { type FormState } from "@/lib/form-state";
import {
  ActionForm,
  CheckboxField,
  FormFooter,
  FormGrid,
  SelectField,
  SubmitButton,
  TextField,
  useFormState,
} from "../ui/form";
import { PatientPicker } from "./patient-picker";

export interface PatientFormValues {
  firstName?: string;
  lastName?: string;
  birthDate?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  postalCode?: string | null;
  preferredChannel?: string;
  preferredLocale?: string;
  source?: string;
  campaign?: string | null;
  insurerId?: string | null;
  policyNumber?: string | null;
  coverageValidTo?: string | null;
  safetyAlert?: string | null;
  tags?: string[];
  pmsSystem?: string | null;
  pmsPatientId?: string | null;
  referrer?: { id: string; name: string } | null;
  guarantor?: { id: string; name: string } | null;
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-x-10 gap-y-4 border-t border-border py-7 first:border-0 first:pt-0 lg:grid-cols-[240px_minmax(0,1fr)]">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {hint ? <p className="mt-1 text-sm text-muted">{hint}</p> : null}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function DuplicateConfirm() {
  const { state } = useFormState();
  const t = useTranslations("patients");
  return state.status === "error" && state.code === "duplicate_patient" ? (
    <CheckboxField name="confirmDuplicate" label={t("notDuplicate")} />
  ) : null;
}

export function PatientForm({
  action,
  values = {},
  insurers,
  submit,
}: {
  action: (state: FormState, data: FormData) => Promise<FormState>;
  values?: PatientFormValues;
  insurers: { id: string; label: string }[];
  submit: string;
}) {
  const t = useTranslations("patients");
  const c = useTranslations("common");
  const channels = useTranslations("enums.channel");
  const sources = useTranslations("enums.leadSource");
  return (
    <ActionForm action={action} className="max-w-4xl space-y-0">
      <Section title={t("person")}>
        <FormGrid>
          <TextField
            name="firstName"
            label={t("firstName")}
            defaultValue={values.firstName}
            maxLength={80}
            autoComplete="off"
          />
          <TextField
            name="lastName"
            label={t("lastName")}
            defaultValue={values.lastName}
            maxLength={120}
            autoComplete="off"
          />
          <TextField
            name="birthDate"
            type="date"
            label={t("birthDate")}
            optional
            defaultValue={values.birthDate ?? ""}
          />
          <TextField
            name="nationalId"
            label={t("nationalId")}
            hint={t("nationalIdHint")}
            optional
            maxLength={20}
            autoComplete="off"
          />
        </FormGrid>
        <PatientPicker
          name="guarantorPatientId"
          label={t("guarantor")}
          hint={t("guarantorHint")}
          initial={values.guarantor}
          optional
        />
      </Section>
      <Section title={t("contact")}>
        <FormGrid>
          <TextField
            name="phone"
            type="tel"
            label={c("phone")}
            optional
            defaultValue={values.phone ?? ""}
            autoComplete="off"
          />
          <TextField
            name="email"
            type="email"
            label={c("email")}
            optional
            defaultValue={values.email ?? ""}
            autoComplete="off"
          />
          <SelectField
            name="preferredChannel"
            label={t("preferredChannel")}
            defaultValue={values.preferredChannel ?? "phone"}
            options={CHANNELS.filter((value) => value !== "in_person").map((value) => ({
              value,
              label: channels(value),
            }))}
          />
          <SelectField
            name="preferredLocale"
            label={t("language")}
            defaultValue={values.preferredLocale ?? "es-ES"}
            options={[
              { value: "es-ES", label: "Español" },
              { value: "en", label: "English" },
            ]}
          />
          <TextField
            name="address"
            label={t("address")}
            optional
            defaultValue={values.address ?? ""}
            className="sm:col-span-2"
            autoComplete="off"
          />
          <TextField
            name="city"
            label={t("city")}
            optional
            defaultValue={values.city ?? ""}
            autoComplete="off"
          />
          <TextField
            name="postalCode"
            label={t("postalCode")}
            optional
            defaultValue={values.postalCode ?? ""}
            autoComplete="off"
          />
        </FormGrid>
      </Section>
      <Section title={t("origin")} hint={t("originHint")}>
        <FormGrid>
          <SelectField
            name="source"
            label={t("source")}
            defaultValue={values.source ?? "other"}
            options={LEAD_SOURCES.map((value) => ({ value, label: sources(value) }))}
          />
          <TextField name="campaign" label={t("campaign")} optional defaultValue={values.campaign ?? ""} />
        </FormGrid>
        <PatientPicker name="referrerPatientId" label={t("referrer")} initial={values.referrer} optional />
      </Section>
      <Section title={t("insurance")} hint={t("insuranceHint")}>
        <FormGrid>
          <SelectField
            name="insurerId"
            label={t("insurer")}
            optional
            placeholder={t("noInsurer")}
            defaultValue={values.insurerId ?? ""}
            options={insurers.map((row) => ({ value: row.id, label: row.label }))}
            className="sm:col-span-2"
          />
          <TextField
            name="policyNumber"
            label={t("policyNumber")}
            optional
            defaultValue={values.policyNumber ?? ""}
          />
          <TextField
            name="coverageValidTo"
            type="date"
            label={t("coverageValidTo")}
            optional
            defaultValue={values.coverageValidTo ?? ""}
          />
        </FormGrid>
      </Section>
      <Section title={t("internal")}>
        <TextField
          name="safetyAlert"
          label={t("safetyAlert")}
          hint={t("safetyAlertHint")}
          optional
          defaultValue={values.safetyAlert ?? ""}
          maxLength={120}
        />
        <TextField
          name="tags"
          label={t("tags")}
          hint={t("tagsHint")}
          optional
          defaultValue={values.tags?.join(", ") ?? ""}
        />
        <FormGrid>
          <TextField
            name="pmsSystem"
            label={t("pmsSystem")}
            hint={t("pmsHint")}
            optional
            defaultValue={values.pmsSystem ?? ""}
          />
          <TextField
            name="pmsPatientId"
            label={t("pmsPatientId")}
            optional
            defaultValue={values.pmsPatientId ?? ""}
          />
        </FormGrid>
        <DuplicateConfirm />
        <FormFooter>
          <SubmitButton>{submit}</SubmitButton>
        </FormFooter>
      </Section>
    </ActionForm>
  );
}
