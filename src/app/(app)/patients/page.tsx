import { UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { FilterBar, FilterSelect, FilterText, Pagination } from "@/components/app/filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatters } from "@/i18n/format";
import { initials } from "@/lib/contact";
import { LEAD_SOURCES, PATIENT_STATUSES } from "@/lib/domain";
import { fullName } from "@/lib/format";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { listPatients, patientFilters, patientTags } from "@/server/modules/patients";
import { PAGE_SIZE } from "@/server/validation";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("patients") };
}

export default async function PatientsPage({ searchParams }: PageProps<"/patients">) {
  const ctx = await requirePage("patients:read");
  const filters = patientFilters.parse(await searchParams);
  const [t, nav, c, statuses, sources, format, { rows, total }, tags] = await Promise.all([
    getTranslations("patients"),
    getTranslations("nav"),
    getTranslations("common"),
    getTranslations("enums.patientStatus"),
    getTranslations("enums.leadSource"),
    formatters(ctx),
    listPatients(ctx, filters),
    patientTags(ctx),
  ]);
  const { page: _page, ...active } = filters;
  const filtered = Boolean(filters.q || filters.status || filters.source || filters.tag);
  const money = can(ctx, "money:read");
  const canWrite = can(ctx, "patients:write");
  const add = (
    <Button asChild variant="primary">
      <Link href="/patients/new">
        <UserPlus aria-hidden /> {t("new")}
      </Link>
    </Button>
  );
  return (
    <>
      <PageHeader title={nav("patients")} subtitle={t("count", { count: total })}>
        {canWrite ? add : null}
      </PageHeader>
      <FilterBar action="/patients" active={filtered} clearHref="/patients">
        <FilterText name="q" label={c("search")} value={filters.q} placeholder={nav("searchHint")} />
        <FilterSelect
          name="status"
          label={c("status")}
          value={filters.status}
          all={t("notArchived")}
          options={PATIENT_STATUSES.map((value) => ({ value, label: statuses(value) }))}
        />
        <FilterSelect
          name="source"
          label={t("source")}
          value={filters.source}
          all={c("all")}
          options={LEAD_SOURCES.map((value) => ({ value, label: sources(value) }))}
        />
        {tags.length > 0 ? (
          <FilterSelect
            name="tag"
            label={t("tag")}
            value={filters.tag}
            all={c("all")}
            options={tags.map((value) => ({ value, label: value }))}
          />
        ) : null}
      </FilterBar>
      {rows.length === 0 ? (
        filtered ? (
          <EmptyState
            title={t("noMatchTitle")}
            action={
              <Button asChild>
                <Link href="/patients">{c("clearFilters")}</Link>
              </Button>
            }
          >
            {t("noMatchBody")}
          </EmptyState>
        ) : (
          <EmptyState title={t("emptyTitle")} action={canWrite ? add : undefined}>
            {t("emptyBody")}
          </EmptyState>
        )
      ) : (
        <Panel flush>
          <div className="hidden md:block">
            <Table label={nav("patients")}>
              <thead>
                <tr>
                  <Th>{c("name")}</Th>
                  <Th>{t("contact")}</Th>
                  <Th>{t("source")}</Th>
                  <Th>{t("lastVisit")}</Th>
                  {money ? <Th className="text-right">{t("openQuotes")}</Th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <Tr key={row.id} className="hover:bg-raised">
                    <Td>
                      <span className="flex items-center gap-3">
                        <Avatar name={fullName(row)} text={initials(fullName(row))} />
                        <span className="min-w-0">
                          <Link
                            href={`/patients/${row.id}`}
                            className="font-medium underline-offset-4 hover:underline"
                          >
                            {fullName(row)}
                          </Link>
                          <span className="mt-0.5 flex flex-wrap gap-1.5 empty:hidden">
                            {row.status !== "active" ? (
                              <Badge tone="outline">{statuses(row.status)}</Badge>
                            ) : null}
                            {row.noShowCount > 1 ? (
                              <Badge tone="warning">{t("noShows", { count: row.noShowCount })}</Badge>
                            ) : null}
                            {row.tags.map((tag) => (
                              <Badge key={tag}>{tag}</Badge>
                            ))}
                          </span>
                        </span>
                      </span>
                    </Td>
                    <Td>
                      <span className="block whitespace-nowrap">{row.phone ?? "–"}</span>
                      <span className="block text-sm text-muted">{row.email}</span>
                    </Td>
                    <Td>{sources(row.source)}</Td>
                    <Td className="whitespace-nowrap">{format.date(row.lastVisitAt)}</Td>
                    {money ? (
                      <Td className="text-right">
                        {row.openPlanCents ? (
                          format.money(row.openPlanCents)
                        ) : (
                          <span className="text-muted">–</span>
                        )}
                      </Td>
                    ) : null}
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <ul className="divide-y divide-rule md:hidden">
            {rows.map((row) => (
              <li key={row.id}>
                <Link href={`/patients/${row.id}`} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={fullName(row)} text={initials(fullName(row))} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{fullName(row)}</span>
                    <span className="block text-sm text-muted">{row.phone ?? row.email}</span>
                  </span>
                  {money && row.openPlanCents ? <span>{format.money(row.openPlanCents)}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
          <Pagination
            page={filters.page}
            total={total}
            pageSize={PAGE_SIZE}
            path="/patients"
            params={active}
          />
        </Panel>
      )}
    </>
  );
}
