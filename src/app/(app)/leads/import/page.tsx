import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BackLink } from "@/components/app/back-link";
import { PageHeader } from "@/components/ui/layout";
import { LEAD_SOURCES } from "@/lib/domain";
import { requirePage } from "@/server/auth/current";
import { ImportForm } from "./import-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("leads"))("import") };
}

export default async function ImportPage() {
  await requirePage("leads:write");
  const [t, nav] = await Promise.all([getTranslations("leads"), getTranslations("nav")]);
  return (
    <div className="max-w-2xl">
      <PageHeader
        title={t("import")}
        subtitle={t("importHint")}
        back={<BackLink href="/leads" label={nav("leads")} />}
      />
      <ImportForm />
      <h2 className="mt-8 mb-2 text-lg font-semibold">{t("importColumns")}</h2>
      <pre
        className="overflow-x-auto rounded-card bg-raised p-4 text-sm"
        tabIndex={0}
      >{`name,phone,email,source,campaign,interest\nLucía Prado,612 000 111,lucia@example.com,google_ads,implantes-otoño,implants`}</pre>
      <p className="mt-3 text-sm text-muted">
        {t("importSources")} {LEAD_SOURCES.join(", ")}.
      </p>
    </div>
  );
}
