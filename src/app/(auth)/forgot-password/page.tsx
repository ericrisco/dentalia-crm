import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ForgotForm } from "./forgot-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth"))("forgotTitle") };
}

export default async function ForgotPage() {
  const t = await getTranslations("auth");
  return (
    <>
      <h1 className="mb-2 text-3xl font-semibold tracking-tight">{t("forgotTitle")}</h1>
      <p className="mb-6 text-muted">{t("forgotBody")}</p>
      <ForgotForm />
    </>
  );
}
