import { FileDown } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Notice, PageHeader, Panel } from "@/components/ui/layout";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings"))("nav.data") };
}

export default async function DataPage() {
  const ctx = await requirePage("clinic:export");
  const t = await getTranslations("settings");
  return (
    <div className="max-w-2xl">
      <PageHeader title={t("nav.data")} subtitle={t("dataHint")} />
      <Panel title={t("exportTitle")} description={t("exportHint")}>
        <div className="space-y-4">
          {can(ctx, "notes:clinical:read") ? null : <Notice>{t("exportNoClinical")}</Notice>}
          <Button asChild variant="primary">
            <a href="/api/clinic/export" download>
              <FileDown aria-hidden /> {t("exportAction")}
            </a>
          </Button>
        </div>
      </Panel>
    </div>
  );
}
