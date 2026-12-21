import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { requirePage } from "@/server/auth/current";
import { listChairs } from "@/server/modules/agenda";
import { ChairDialog } from "../dialogs";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings"))("nav.rooms") };
}

export default async function RoomsPage() {
  const ctx = await requirePage("settings:manage");
  const [t, chairs] = await Promise.all([getTranslations("settings"), listChairs(ctx, false)]);
  return (
    <div className="max-w-2xl">
      <PageHeader title={t("nav.rooms")} subtitle={t("roomsHint")}>
        <ChairDialog />
      </PageHeader>
      {chairs.length === 0 ? (
        <EmptyState title={t("roomsNone")}>{t("roomsNoneBody")}</EmptyState>
      ) : (
        <Panel flush>
          <ul className="divide-y divide-rule">
            {chairs.map((chair) => (
              <li key={chair.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                <span>
                  {chair.name}
                  {!chair.isActive ? (
                    <Badge tone="outline" className="ml-2">
                      {t("inactive")}
                    </Badge>
                  ) : null}
                </span>
                <ChairDialog chair={chair} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
