import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm, FormFooter, FormGrid, SelectField, SubmitButton, TextField } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/layout";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { saveClinicAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("settings") };
}

const ZONES = [
  "Europe/Madrid",
  "Atlantic/Canary",
  "Europe/Lisbon",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Rome",
  "America/Mexico_City",
  "America/Bogota",
  "America/Santiago",
  "America/Argentina/Buenos_Aires",
  "America/Lima",
];

export default async function ClinicSettingsPage() {
  const ctx = await requirePage("catalogue:read");
  if (!can(ctx, "settings:manage")) redirect("/settings/catalogue");
  const { clinic } = ctx;
  const [t, c] = await Promise.all([getTranslations("settings"), getTranslations("common")]);
  const zones = ZONES.includes(clinic.timezone) ? ZONES : [clinic.timezone, ...ZONES];
  return (
    <div className="max-w-3xl">
      <PageHeader title={t("nav.clinic")} subtitle={t("clinicHint")} />
      <ActionForm action={saveClinicAction} success={c("saved")}>
        <FormGrid>
          <TextField name="name" label={t("clinicName")} defaultValue={clinic.name} />
          <TextField name="legalName" label={t("legalName")} defaultValue={clinic.legalName} />
          <TextField name="taxId" label={t("taxId")} defaultValue={clinic.taxId} />
          <TextField
            name="sanitaryRegistry"
            label={t("registry")}
            optional
            defaultValue={clinic.sanitaryRegistry}
          />
          <TextField name="address" label={t("address")} defaultValue={clinic.address} />
          <TextField name="city" label={t("city")} defaultValue={clinic.city} />
          <TextField name="phone" type="tel" label={c("phone")} defaultValue={clinic.phone} />
          <TextField name="email" type="email" label={c("email")} defaultValue={clinic.email} />
        </FormGrid>
        <h2 className="border-t border-border pt-6 text-lg font-semibold">{t("howYouWork")}</h2>
        <FormGrid>
          <TextField name="opensAt" type="time" label={t("opensAt")} defaultValue={clinic.opensAt} />
          <TextField name="closesAt" type="time" label={t("closesAt")} defaultValue={clinic.closesAt} />
          <SelectField
            name="timezone"
            label={t("timezone")}
            hint={t("timezoneHint")}
            defaultValue={clinic.timezone}
            options={zones.map((value) => ({ value, label: value.replaceAll("_", " ") }))}
          />
          <SelectField
            name="defaultLocale"
            label={t("defaultLanguage")}
            hint={t("defaultLanguageHint")}
            defaultValue={clinic.defaultLocale}
            options={[
              { value: "es-ES", label: "Español" },
              { value: "en", label: "English" },
            ]}
          />
          <TextField
            name="leadSlaMinutes"
            type="number"
            min={1}
            max={1440}
            label={t("sla")}
            hint={t("slaHint")}
            defaultValue={clinic.leadSlaMinutes}
          />
          <TextField
            name="firstVisitMaxDays"
            type="number"
            min={1}
            max={60}
            label={t("firstVisitDays")}
            hint={t("firstVisitDaysHint")}
            defaultValue={clinic.firstVisitMaxDays}
          />
          <TextField
            name="quoteValidityDays"
            type="number"
            min={1}
            max={365}
            label={t("quoteDays")}
            hint={t("quoteDaysHint")}
            defaultValue={clinic.quoteValidityDays}
          />
        </FormGrid>
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </div>
  );
}
