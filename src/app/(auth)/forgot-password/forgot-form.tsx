"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { Notice } from "@/components/ui/layout";
import { forgotAction } from "../actions";

export function ForgotForm() {
  const t = useTranslations("auth");
  const [sent, setSent] = useState(false);
  return (
    <>
      {sent ? (
        <Notice tone="positive" role="status">
          {t("forgotSent")}
        </Notice>
      ) : (
        <ActionForm action={forgotAction} onSuccess={() => setSent(true)}>
          <TextField name="email" type="email" label={t("email")} autoComplete="username" />
          <SubmitButton className="w-full">{t("forgotAction")}</SubmitButton>
        </ActionForm>
      )}
      <p className="mt-6">
        <Link href="/login" className="text-accent underline underline-offset-4">
          {t("backToLogin")}
        </Link>
      </p>
    </>
  );
}
