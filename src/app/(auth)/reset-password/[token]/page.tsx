import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { resetAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth"))("resetTitle"), referrer: "no-referrer" };
}

export default async function ResetPage({ params }: PageProps<"/reset-password/[token]">) {
  const t = await getTranslations("auth");
  const { token } = await params;
  return (
    <>
      <h1 className="mb-2 text-3xl font-semibold tracking-tight">{t("resetTitle")}</h1>
      <p className="mb-6 text-muted">{t("resetBody")}</p>
      <ActionForm action={resetAction.bind(null, token)}>
        <TextField
          name="password"
          type="password"
          label={t("newPassword")}
          hint={t("passwordHint")}
          autoComplete="new-password"
        />
        <SubmitButton className="w-full">{t("resetAction")}</SubmitButton>
      </ActionForm>
    </>
  );
}
