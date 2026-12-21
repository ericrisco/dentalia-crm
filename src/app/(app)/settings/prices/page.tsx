import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LinkTabs } from "@/components/app/filters";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatters } from "@/i18n/format";
import { amountInput } from "@/lib/money";
import { today } from "@/lib/time";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { listPriceLists, priceListItems } from "@/server/modules/catalogue";
import { PriceDialog, PriceListDialog } from "../dialogs";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings"))("nav.prices") };
}

export default async function PricesPage({ searchParams }: PageProps<"/settings/prices">) {
  const ctx = await requirePage("money:read");
  const { list } = await searchParams;
  const [t, units, format, lists] = await Promise.all([
    getTranslations("settings"),
    getTranslations("enums.unit"),
    formatters(ctx),
    listPriceLists(ctx),
  ]);
  const selected =
    lists.find((row) => row.list.id === list) ?? lists.find((row) => row.insurer === null) ?? lists[0];
  const canWrite = can(ctx, "catalogue:write");
  const detail = selected ? await orNotFound(priceListItems(ctx, selected.list.id)) : null;
  return (
    <>
      <PageHeader title={t("nav.prices")} subtitle={t("pricesHint")}>
        {canWrite ? <PriceListDialog today={today(ctx.clinic.timezone, ctx.now())} /> : null}
      </PageHeader>
      {selected && detail ? (
        <>
          <LinkTabs
            label={t("nav.prices")}
            tabs={lists.map((row) => ({
              href: `/settings/prices?list=${row.list.id}`,
              label: row.list.name,
              active: row.list.id === selected.list.id,
            }))}
          />
          <p className="mb-4 text-muted">
            {selected.insurer ? `${selected.insurer.name} · ${selected.insurer.planName}. ` : ""}
            {selected.list.validTo
              ? t("validRange", {
                  from: format.day(selected.list.validFrom),
                  to: format.day(selected.list.validTo),
                })
              : t("validSince", { from: format.day(selected.list.validFrom) })}
          </p>
          <Panel flush>
            <Table label={selected.list.name}>
              <thead>
                <tr>
                  <Th>{t("procedure")}</Th>
                  <Th>{t("unit")}</Th>
                  <Th className="text-right">{t("price")}</Th>
                  {canWrite ? <Th /> : null}
                </tr>
              </thead>
              <tbody>
                {detail.items.map(({ procedure, item }) => (
                  <Tr key={procedure.id}>
                    <Td>
                      <span className="font-medium">{format.procedure(procedure)}</span>{" "}
                      <span className="text-sm text-muted">{procedure.code}</span>
                    </Td>
                    <Td>{units(procedure.unit)}</Td>
                    <Td className="text-right">
                      {item ? (
                        item.included ? (
                          t("included")
                        ) : (
                          format.money(item.priceCents)
                        )
                      ) : (
                        <span className="text-muted">{t("noPrice")}</span>
                      )}
                    </Td>
                    {canWrite ? (
                      <Td className="text-right">
                        <PriceDialog
                          listId={selected.list.id}
                          procedureId={procedure.id}
                          name={format.procedure(procedure)}
                          price={item ? amountInput(item.priceCents, format.locale) : ""}
                          included={item?.included ?? false}
                        />
                      </Td>
                    ) : null}
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Panel>
        </>
      ) : (
        <EmptyState title={t("pricesNone")}>{t("pricesNoneBody")}</EmptyState>
      )}
    </>
  );
}
