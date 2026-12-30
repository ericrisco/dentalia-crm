import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FlashNotice } from "@/components/app/flash-notice";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { currentSession } from "@/server/auth/current";
import { loginAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth"))("loginTitle") };
}

export default async function LoginPage() {
  if (await currentSession()) redirect("/");
  const t = await getTranslations("auth");
  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">{t("loginTitle")}</h1>
      <FlashNotice param="reset">{t("resetDone")}</FlashNotice>
      <ActionForm action={loginAction}>
        <TextField name="email" type="email" label={t("email")} autoComplete="username" autoFocus />
        <TextField name="password" type="password" label={t("password")} autoComplete="current-password" />
        <SubmitButton className="w-full">{t("loginAction")}</SubmitButton>
      </ActionForm>
      <p className="mt-6">
        <Link href="/forgot-password" className="text-accent underline underline-offset-4">
          {t("forgotLink")}
        </Link>
      </p>
    </>
  );
}
