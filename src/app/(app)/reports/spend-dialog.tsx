"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ActionForm, FormFooter, FormGrid, SelectField, SubmitButton, TextField } from "@/components/ui/form";
import { LEAD_SOURCES } from "@/lib/domain";
import { spendAction } from "./actions";

export function SpendDialog({ month }: { month: string }) {
  const t = useTranslations("reports");
  const c = useTranslations("common");
  const sources = useTranslations("enums.leadSource");
  return (
    <Dialog
      title={t("spendTitle")}
      description={t("spendHint")}
      trigger={<Button size="sm">{t("spendAdd")}</Button>}
    >
      <ActionForm action={spendAction} success={c("saved")}>
        <SelectField
          name="source"
          label={t("source")}
          options={LEAD_SOURCES.map((value) => ({ value, label: sources(value) }))}
          defaultValue="google_ads"
        />
        <FormGrid>
          <TextField name="month" type="month" label={t("spendMonth")} defaultValue={month} />
          <TextField name="amount" label={t("spendAmount")} inputMode="decimal" />
        </FormGrid>
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}
