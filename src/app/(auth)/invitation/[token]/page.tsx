import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { Notice } from "@/components/ui/layout";
import { findInvitation } from "@/server/auth/service";
import { database } from "@/server/db";
import { acceptInvitationAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth"))("inviteTitle"), referrer: "no-referrer" };
}

export default async function InvitationPage({ params }: PageProps<"/invitation/[token]">) {
  const [t, roles, errors] = await Promise.all([
    getTranslations("auth"),
    getTranslations("enums.role"),
    getTranslations("errors"),
  ]);
  const { token } = await params;
  const found = await findInvitation(database(), token);
  if (!found) {
    return (
      <>
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">{t("inviteTitle")}</h1>
        <Notice tone="negative">{errors("link_expired")}</Notice>
        <p className="mt-6">
          <Link href="/login" className="text-accent underline underline-offset-4">
            {t("backToLogin")}
          </Link>
        </p>
      </>
    );
  }
  return (
    <>
      <h1 className="mb-2 text-3xl font-semibold tracking-tight">{t("inviteTitle")}</h1>
      <p className="mb-6 text-muted">
        {t("inviteBody", {
          clinic: found.clinicName,
          email: found.invitation.email,
          roles: found.invitation.roles.map((role) => roles(role)).join(", "),
        })}
      </p>
      <ActionForm action={acceptInvitationAction.bind(null, token)}>
        <TextField
          name="name"
          label={t("yourName")}
          defaultValue={found.invitation.name}
          autoComplete="name"
        />
        <TextField
          name="password"
          type="password"
          label={t("newPassword")}
          hint={t("passwordHint")}
          autoComplete="new-password"
        />
        <SubmitButton className="w-full">{t("inviteAction")}</SubmitButton>
      </ActionForm>
      <p className="mt-6 text-sm text-muted">{t("confidentiality")}</p>
    </>
  );
}
