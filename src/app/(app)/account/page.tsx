import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LanguageLinks } from "@/components/app/language-links";
import { ActionForm, SubmitButton, TextField } from "@/components/ui/form";
import { Facts, PageHeader, Panel } from "@/components/ui/layout";
import { requireCtx } from "@/server/auth/current";
import { changePasswordAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("account") };
}

export default async function AccountPage() {
  const ctx = await requireCtx();
  const [t, nav, auth, c, roles] = await Promise.all([
    getTranslations("account"),
    getTranslations("nav"),
    getTranslations("auth"),
    getTranslations("common"),
    getTranslations("enums.role"),
  ]);
  return (
    <>
      <PageHeader title={nav("account")} />
      <div className="grid grid-cols-1 max-w-4xl items-start gap-5 lg:grid-cols-2">
        <Panel title={ctx.actor.name}>
          <Facts
            items={[
              [t("clinic"), ctx.clinic.name],
              [t("roles"), ctx.actor.roles.map((role) => roles(role)).join(", ")],
            ]}
          />
          <h2 className="mt-5 mb-1 font-semibold">{nav("language")}</h2>
          <LanguageLinks />
        </Panel>
        <Panel title={t("changePassword")} description={t("changePasswordHint")}>
          <ActionForm action={changePasswordAction}>
            <TextField
              name="current"
              type="password"
              label={t("currentPassword")}
              autoComplete="current-password"
            />
            <TextField
              name="password"
              type="password"
              label={auth("newPassword")}
              hint={auth("passwordHint")}
              autoComplete="new-password"
            />
            <SubmitButton>{c("save")}</SubmitButton>
          </ActionForm>
        </Panel>
      </div>
    </>
  );
}
