import { FileUp, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { FilterBar, FilterSelect, FilterText, LinkTabs, Pagination } from "@/components/app/filters";
import { LeadStageBadge } from "@/components/app/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatters } from "@/i18n/format";
import { LEAD_SOURCES, LEAD_STAGES } from "@/lib/domain";
import { query } from "@/lib/utils";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { leadFilters, listLeads } from "@/server/modules/leads";
import { staffOptions } from "@/server/modules/users";
import { PAGE_SIZE } from "@/server/validation";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("leads") };
}

export default async function LeadsPage({ searchParams }: PageProps<"/leads">) {
  const ctx = await requirePage("leads:read");
  const filters = leadFilters.parse(await searchParams);
  const [t, nav, c, stages, sources, interests, format, leads, staff] = await Promise.all([
    getTranslations("leads"),
    getTranslations("nav"),
    getTranslations("common"),
    getTranslations("enums.leadStage"),
    getTranslations("enums.leadSource"),
    getTranslations("enums.leadInterest"),
    formatters(ctx),
    listLeads(ctx, filters),
    staffOptions(ctx),
  ]);
  const { page: _page, ...active } = filters;
  const filtered = Boolean(filters.q || filters.source || filters.owner || filters.late);
  const canWrite = can(ctx, "leads:write");
  const now = ctx.now().getTime();
  const sla = ctx.clinic.leadSlaMinutes;
  return (
    <>
      <PageHeader title={nav("leads")} subtitle={t("subtitle", { minutes: sla })}>
        {canWrite ? (
          <>
            <Button asChild>
              <Link href="/leads/import">
                <FileUp aria-hidden /> {t("import")}
              </Link>
            </Button>
            <Button asChild variant="primary">
              <Link href="/leads/new">
                <UserPlus aria-hidden /> {t("new")}
              </Link>
            </Button>
          </>
        ) : null}
      </PageHeader>
      <LinkTabs
        label={t("stage")}
        tabs={[
          {
            href: `/leads${query({ ...active, stage: undefined })}`,
            label: c("all"),
            count: leads.all,
            active: !filters.stage,
          },
          ...LEAD_STAGES.map((stage) => ({
            href: `/leads${query({ ...active, stage })}`,
            label: stages(stage),
            count: leads.counts[stage],
            active: filters.stage === stage,
          })),
        ]}
      />
      <FilterBar
        action="/leads"
        keep={{ stage: filters.stage, late: filters.late }}
        active={filtered}
        clearHref={`/leads${query({ stage: filters.stage })}`}
      >
        <FilterText name="q" label={c("search")} value={filters.q} placeholder={nav("searchHint")} />
        <FilterSelect
          name="source"
          label={t("source")}
          value={filters.source}
          all={c("all")}
          options={LEAD_SOURCES.map((value) => ({ value, label: sources(value) }))}
        />
        <FilterSelect
          name="owner"
          label={t("owner")}
          value={filters.owner}
          all={c("all")}
          options={staff.map((user) => ({ value: user.id, label: user.name }))}
        />
      </FilterBar>
      {leads.rows.length === 0 ? (
        filtered || filters.stage ? (
          <EmptyState
            title={t("noMatchTitle")}
            action={
              <Button asChild>
                <Link href="/leads">{c("clearFilters")}</Link>
              </Button>
            }
          >
            {t("noMatchBody")}
          </EmptyState>
        ) : (
          <EmptyState
            title={t("emptyTitle")}
            action={
              canWrite ? (
                <Button asChild variant="primary">
                  <Link href="/leads/new">{t("new")}</Link>
                </Button>
              ) : undefined
            }
          >
            {t("emptyBody")}
          </EmptyState>
        )
      ) : (
        <Panel flush>
          <div className="hidden md:block">
            <Table label={nav("leads")}>
              <thead>
                <tr>
                  <Th>{c("name")}</Th>
                  <Th>{t("interest")}</Th>
                  <Th>{t("source")}</Th>
                  <Th>{t("stage")}</Th>
                  <Th>{t("owner")}</Th>
                  <Th className="text-right">{t("arrived")}</Th>
                  <Th className="text-right">{t("firstAnswer")}</Th>
                </tr>
              </thead>
              <tbody>
                {leads.rows.map(({ lead, owner }) => (
                  <Tr key={lead.id} className="hover:bg-raised">
                    <Td>
                      <Link
                        href={`/leads/${lead.id}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {lead.name}
                      </Link>
                      <span className="block text-sm text-muted">{lead.phone ?? lead.email}</span>
                    </Td>
                    <Td>{interests(lead.interest)}</Td>
                    <Td>
                      {sources(lead.source)}
                      {lead.campaign ? (
                        <span className="block text-sm text-muted">{lead.campaign}</span>
                      ) : null}
                    </Td>
                    <Td>
                      <LeadStageBadge stage={lead.stage} />
                    </Td>
                    <Td className={owner ? "" : "text-muted"}>{owner ?? c("unassigned")}</Td>
                    <Td className="text-right whitespace-nowrap">{format.dateTime(lead.createdAt)}</Td>
                    <Td className="text-right">
                      <Response lead={lead} now={now} sla={sla} waited={format.waited} />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <ul className="divide-y divide-rule md:hidden">
            {leads.rows.map(({ lead }) => (
              <li key={lead.id}>
                <Link href={`/leads/${lead.id}`} className="flex items-start gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{lead.name}</span>
                    <span className="block text-sm text-muted">
                      {interests(lead.interest)} · {sources(lead.source)}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <LeadStageBadge stage={lead.stage} />
                    <Response lead={lead} now={now} sla={sla} waited={format.waited} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination
            page={filters.page}
            total={leads.total}
            pageSize={PAGE_SIZE}
            path="/leads"
            params={active}
          />
        </Panel>
      )}
    </>
  );
}

/** Speed to lead: how long the first answer took, or how long the person has been waiting. */
function Response({
  lead,
  now,
  sla,
  waited,
}: {
  lead: { stage: string; createdAt: Date; firstResponseAt: Date | null };
  now: number;
  sla: number;
  waited: (since: Date) => string;
}) {
  if (lead.firstResponseAt) {
    const minutes = Math.round((lead.firstResponseAt.getTime() - lead.createdAt.getTime()) / 60_000);
    return (
      <span className="text-sm whitespace-nowrap text-muted">{waited(new Date(now - minutes * 60_000))}</span>
    );
  }
  if (lead.stage !== "new") return <span className="text-muted">–</span>;
  return (
    <Badge tone={now - lead.createdAt.getTime() > sla * 60_000 ? "negative" : "warning"}>
      {waited(lead.createdAt)}
    </Badge>
  );
}
