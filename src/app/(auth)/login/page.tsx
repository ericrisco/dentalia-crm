import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { Notice } from "@/components/ui/layout";
import { currentSession } from "@/server/auth/current";
import { loginAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth"))("loginTitle") };
}

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await currentSession()) redirect("/");
  const t = await getTranslations("auth");
  const { reset } = await searchParams;
  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">{t("loginTitle")}</h1>
      {reset ? (
        <div className="mb-4">
          <Notice tone="positive" role="status">
            {t("resetDone")}
          </Notice>
        </div>
      ) : null}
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
