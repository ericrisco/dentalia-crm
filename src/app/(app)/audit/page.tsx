import { ShieldCheck, ShieldX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { FilterBar, FilterSelect, FilterText } from "@/components/app/filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, Notice, PageHeader, Panel } from "@/components/ui/layout";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatters } from "@/i18n/format";
import { fullName } from "@/lib/format";
import { query } from "@/lib/utils";
import { requirePage } from "@/server/auth/current";
import { auditActions, auditFilters, checkAuditChain, listAudit } from "@/server/modules/records";
import { staffOptions } from "@/server/modules/users";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("audit") };
}

export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  const ctx = await requirePage("audit:read");
  const search = await searchParams;
  const filters = auditFilters.parse(search);
  const verify = search.verify === "1";
  const [t, nav, c, format, { rows, hasMore }, actions, staff, chain] = await Promise.all([
    getTranslations("audit"),
    getTranslations("nav"),
    getTranslations("common"),
    formatters(ctx),
    listAudit(ctx, filters),
    auditActions(ctx),
    staffOptions(ctx),
    verify ? checkAuditChain(ctx) : null,
  ]);
  const { before: _before, ...active } = filters;
  const actionName = (action: string) => {
    const key = `actions.${action.replaceAll(".", "_")}` as never;
    return t.has(key) ? t(key) : action;
  };
  return (
    <>
      <PageHeader title={nav("audit")} subtitle={t("subtitle")}>
        <Button asChild>
          <Link href={`/audit${query({ ...active, verify: 1 })}`}>
            <ShieldCheck aria-hidden /> {t("verify")}
          </Link>
        </Button>
      </PageHeader>
      {chain ? (
        <div className="mb-5">
          <Notice tone={chain.ok ? "positive" : "negative"} role="status">
            <span className="flex items-center gap-2.5">
              {chain.ok ? (
                <ShieldCheck className="size-5 shrink-0" aria-hidden />
              ) : (
                <ShieldX className="size-5 shrink-0" aria-hidden />
              )}
              {chain.ok ? t("chainOk", { count: chain.rows }) : t("chainBroken", { seq: chain.brokenAtSeq })}
            </span>
          </Notice>
        </div>
      ) : null}
      <FilterBar
        action="/audit"
        keep={{ patient: filters.patient }}
        active={Object.values(active).some(Boolean)}
        clearHref="/audit"
      >
        <FilterSelect
          name="actor"
          label={t("person")}
          value={filters.actor}
          all={c("all")}
          options={staff.map((user) => ({ value: user.id, label: user.name }))}
        />
        <FilterSelect
          name="action"
          label={t("action")}
          value={filters.action}
          all={c("all")}
          options={actions.map((value) => ({ value, label: actionName(value) }))}
        />
        <FilterText name="from" type="date" label={t("from")} value={filters.from} />
        <FilterText name="to" type="date" label={t("to")} value={filters.to} />
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title={t("emptyTitle")}>{t("emptyBody")}</EmptyState>
      ) : (
        <Panel flush>
          <Table label={nav("audit")}>
            <thead>
              <tr>
                <Th>{t("when")}</Th>
                <Th>{t("person")}</Th>
                <Th>{t("action")}</Th>
                <Th>{t("patient")}</Th>
                <Th>{t("detail")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ entry, actor, token, patient }) => (
                <Tr key={entry.id}>
                  <Td className="align-top whitespace-nowrap">{format.dateTime(entry.at)}</Td>
                  <Td className="align-top">
                    {actor ?? c("system")}
                    {entry.actorType === "agent" ? (
                      <Badge tone="accent" className="ml-2">
                        {c("agent")}: {token}
                      </Badge>
                    ) : null}
                  </Td>
                  <Td className="align-top">{actionName(entry.action)}</Td>
                  <Td className="align-top">
                    {entry.patientId && patient ? (
                      <Link
                        href={`/audit/patient/${entry.patientId}`}
                        className="text-accent underline underline-offset-4"
                      >
                        {fullName(patient)}
                      </Link>
                    ) : (
                      <span className="text-muted">–</span>
                    )}
                  </Td>
                  <Td className="max-w-md align-top text-sm break-words text-muted">
                    {Object.keys(entry.changes).length > 0 ? (
                      <details>
                        <summary className="w-fit">
                          {Object.keys(entry.changes).slice(0, 4).join(", ")}
                        </summary>
                        <pre className="mt-1 whitespace-pre-wrap">
                          {JSON.stringify(entry.changes, null, 2)}
                        </pre>
                      </details>
                    ) : null}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          {hasMore ? (
            <div className="border-t border-rule px-5 py-3">
              <Button asChild size="sm">
                <Link href={`/audit${query({ ...active, before: rows.at(-1)!.entry.seq })}`}>
                  {t("older")}
                </Link>
              </Button>
            </div>
          ) : null}
        </Panel>
      )}
    </>
  );
}
