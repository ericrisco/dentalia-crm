import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FilterBar, FilterSelect, FilterText } from "@/components/app/filters";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatters } from "@/i18n/format";
import { SPECIALTIES } from "@/lib/domain";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { listProcedures } from "@/server/modules/catalogue";
import { ProcedureDialog } from "../dialogs";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings"))("nav.catalogue") };
}

export default async function CataloguePage({ searchParams }: PageProps<"/settings/catalogue">) {
  const ctx = await requirePage("catalogue:read");
  const search = (await searchParams) as { q?: string; specialty?: string };
  const [t, c, enums, format, rows] = await Promise.all([
    getTranslations("settings"),
    getTranslations("common"),
    getTranslations("enums"),
    formatters(ctx),
    listProcedures(ctx, search),
  ]);
  const canWrite = can(ctx, "catalogue:write");
  return (
    <>
      <PageHeader title={t("nav.catalogue")} subtitle={t("catalogueHint")}>
        {canWrite ? <ProcedureDialog /> : null}
      </PageHeader>
      <FilterBar
        action="/settings/catalogue"
        active={Boolean(search.q || search.specialty)}
        clearHref="/settings/catalogue"
      >
        <FilterText name="q" label={c("search")} value={search.q} />
        <FilterSelect
          name="specialty"
          label={t("specialty")}
          value={search.specialty}
          all={c("all")}
          options={SPECIALTIES.map((value) => ({ value, label: enums(`specialty.${value}`) }))}
        />
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title={t("catalogueNone")}>{t("catalogueNoneBody")}</EmptyState>
      ) : (
        <Panel flush>
          <Table label={t("nav.catalogue")}>
            <thead>
              <tr>
                <Th>{t("procedure")}</Th>
                <Th>{t("specialty")}</Th>
                <Th>{t("unit")}</Th>
                <Th className="text-right">{t("durationMinutes")}</Th>
                {canWrite ? <Th /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Tr key={row.id}>
                  <Td>
                    <span className="font-medium">{format.procedure(row)}</span>
                    <span className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                      {row.code}
                      {row.hygienistAllowed ? <Badge>{enums("role.hygienist")}</Badge> : null}
                      {row.labRequired ? <Badge>{t("lab")}</Badge> : null}
                      {row.vatRegime === "standard_21" ? <Badge tone="warning">{t("vatShort")}</Badge> : null}
                      {!row.isActive ? <Badge tone="outline">{t("inactive")}</Badge> : null}
                    </span>
                  </Td>
                  <Td>{enums(`specialty.${row.specialty}`)}</Td>
                  <Td>{enums(`unit.${row.unit}`)}</Td>
                  <Td className="text-right">
                    {row.sessions > 1 ? `${row.sessions} × ${row.durationMinutes}` : row.durationMinutes}
                  </Td>
                  {canWrite ? (
                    <Td className="text-right">
                      <ProcedureDialog procedure={row} />
                    </Td>
                  ) : null}
                </Tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}
    </>
  );
}
