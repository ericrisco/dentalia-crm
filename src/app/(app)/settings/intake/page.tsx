import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { ActionButton } from "@/components/ui/form";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { requirePage } from "@/server/auth/current";
import { env } from "@/server/env";
import { listIntakeSources } from "@/server/modules/intake";
import { intakeActiveAction } from "../actions";
import { IntakeDialog } from "../dialogs";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings"))("nav.intake") };
}

export default async function IntakePage() {
  const ctx = await requirePage("settings:manage");
  const [t, sources, format, rows] = await Promise.all([
    getTranslations("settings"),
    getTranslations("enums.leadSource"),
    formatters(ctx),
    listIntakeSources(ctx),
  ]);
  const endpoint = `${env().APP_URL}/api/webhooks/leads`;
  return (
    <div className="max-w-3xl">
      <PageHeader title={t("nav.intake")} subtitle={t("intakeHint")}>
        <IntakeDialog endpoint={endpoint} />
      </PageHeader>
      {rows.length === 0 ? (
        <EmptyState title={t("intakeNone")}>{t("intakeNoneBody")}</EmptyState>
      ) : (
        <Panel flush>
          <ul className="divide-y divide-rule">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="font-medium">
                    {row.name} <span className="font-normal text-muted">· {sources(row.source)}</span>
                    {!row.isActive ? (
                      <Badge tone="outline" className="ml-2">
                        {t("inactive")}
                      </Badge>
                    ) : null}
                  </p>
                  <p className="overflow-x-auto text-sm text-muted">
                    <code>{`${endpoint}/${row.id}`}</code>
                  </p>
                  <p className="text-sm text-muted">
                    {row.lastUsedAt
                      ? t("lastUsed", { date: format.dateTime(row.lastUsedAt) })
                      : t("neverUsed")}
                  </p>
                </div>
                <ActionButton
                  action={intakeActiveAction.bind(null, row.id, !row.isActive)}
                  size="sm"
                  success={row.isActive ? t("switchedOff") : t("switchedOn")}
                >
                  {row.isActive ? t("switchOff") : t("switchOn")}
                </ActionButton>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
