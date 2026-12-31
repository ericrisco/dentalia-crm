import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { type BoardCard } from "@/components/app/board";
import { FilterBar, FilterSelect, LinkTabs } from "@/components/app/filters";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { initials } from "@/lib/contact";
import { LEAD_SOURCES, type LeadStage, type PlanStage, VALUE_BANDS } from "@/lib/domain";
import { fullName, planRef } from "@/lib/format";
import { today } from "@/lib/time";
import { query } from "@/lib/utils";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { listProfessionals } from "@/server/modules/agenda";
import { boardFilters, leadBoard, planBoard } from "@/server/modules/boards";
import { allowedMoves } from "@/server/modules/plans";
import { staffOptions } from "@/server/modules/users";
import { LeadBoard, PlanBoard } from "./boards";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("pipeline") };
}

/** `answer` and `decide` are markers, not stages: that move needs a dialog first. */
const LEAD_MOVES: Record<LeadStage, string[]> = {
  new: ["contacted", "answer", "visit_booked", "lost"],
  contacted: ["visit_booked", "converted", "lost"],
  visit_booked: ["contacted", "attended", "converted", "lost"],
  attended: ["converted", "lost"],
  converted: [],
  lost: ["contacted"],
};
const planMoves = (stage: PlanStage) => [
  ...allowedMoves(stage),
  ...(stage === "draft" ? ["presented"] : []),
  ...(stage === "presented" || stage === "negotiation" ? ["accepted", "decide"] : []),
];

export default async function PipelinePage({ searchParams }: PageProps<"/pipeline">) {
  const ctx = await requirePage("money:read");
  const search = await searchParams;
  const filters = boardFilters.parse(search);
  const canLeads = can(ctx, "leads:read");
  const board = search.board === "leads" && canLeads ? "leads" : "plans";
  const [t, nav, c, enums, format, staff, professionals] = await Promise.all([
    getTranslations("pipeline"),
    getTranslations("nav"),
    getTranslations("common"),
    getTranslations("enums"),
    formatters(ctx),
    staffOptions(ctx),
    listProfessionals(ctx),
  ]);
  const day = today(ctx.clinic.timezone, ctx.now());
  const waiting = board === "plans" ? filters.waiting : undefined;
  const filtered = Boolean(filters.owner || filters.dentist || filters.source || filters.band || waiting);
  const dentists = professionals.filter(
    (user) => user.roles.includes("dentist") || user.roles.includes("external_dentist"),
  );
  const isWaiting = (stage: string) => stage === "presented" || stage === "negotiation";
  let content;
  let empty = false;
  if (board === "leads") {
    const columns = await leadBoard(ctx, filters);
    empty = columns.every((column) => column.count === 0);
    const canMove = can(ctx, "leads:write");
    content = (
      <LeadBoard
        columns={columns.map((column) => ({
          stage: column.stage,
          label: enums(`leadStage.${column.stage}`),
          hint: t(`leadHint.${column.stage}`),
          count: column.count,
          cards: column.cards.map(({ lead, owner }): BoardCard => ({
            id: lead.id,
            href: `/leads/${lead.id}`,
            title: lead.name,
            lines: [
              `${enums(`leadInterest.${lead.interest}`)} · ${enums(`leadSource.${lead.source}`)}`,
              ...(lead.lostReason ? [enums(`leadLostReason.${lead.lostReason}`)] : []),
            ],
            owner: owner ? initials(owner) : undefined,
            age: format.waited(lead.stageChangedAt),
            moves: canMove
              ? LEAD_MOVES[lead.stage].filter((stage) => stage !== "answer" || !lead.firstResponseAt)
              : [],
          })),
        }))}
      />
    );
  } else {
    const columns = await planBoard(ctx, filters);
    empty = columns.every((column) => column.count === 0);
    const canMove = can(ctx, "plans:commercial");
    content = (
      <PlanBoard
        currency={ctx.clinic.currency}
        columns={columns.map((column) => ({
          stage: column.stage,
          label: enums(`planStage.${column.stage}`),
          hint: "",
          count: column.count,
          amount: format.money(column.cents),
          cards: column.cards.map(({ plan, patient, owner }): BoardCard => ({
            id: plan.id,
            href: `/plans/${plan.id}`,
            title: fullName(patient),
            lines: [
              `${planRef(plan.number)} · ${plan.title}`,
              ...(plan.lostReason ? [enums(`planLostReason.${plan.lostReason}`)] : []),
            ],
            amount: format.money(plan.acceptedCents ?? plan.totalCents),
            followup: isWaiting(plan.stage)
              ? {
                  text: plan.nextFollowupOn ? format.relativeDay(plan.nextFollowupOn) : t("noFollowup"),
                  late: !plan.nextFollowupOn || plan.nextFollowupOn < day,
                }
              : null,
            owner: owner ? initials(owner) : undefined,
            age: format.waited(plan.stageChangedAt),
            moves: canMove ? planMoves(plan.stage) : [],
          })),
        }))}
      />
    );
  }
  return (
    <>
      <PageHeader
        title={nav("pipeline")}
        subtitle={board === "leads" ? t("leadsSubtitle") : t("plansSubtitle")}
      />
      {canLeads ? (
        <LinkTabs
          label={nav("pipeline")}
          tabs={[
            { href: "/pipeline?board=plans", label: t("plans"), active: board === "plans" },
            { href: "/pipeline?board=leads", label: t("leads"), active: board === "leads" },
          ]}
        />
      ) : null}
      <FilterBar
        action="/pipeline"
        keep={{ board }}
        active={filtered}
        clearHref={`/pipeline${query({ board })}`}
      >
        <FilterSelect
          name="owner"
          label={board === "leads" ? t("owner") : t("coordinator")}
          value={filters.owner}
          all={c("all")}
          options={staff.map((user) => ({ value: user.id, label: user.name }))}
        />
        {board === "plans" ? (
          <FilterSelect
            name="dentist"
            label={t("dentist")}
            value={filters.dentist}
            all={c("all")}
            options={dentists.map((user) => ({ value: user.id, label: user.name }))}
          />
        ) : null}
        <FilterSelect
          name="source"
          label={t("source")}
          value={filters.source}
          all={c("all")}
          options={LEAD_SOURCES.map((value) => ({ value, label: enums(`leadSource.${value}`) }))}
        />
        {board === "plans" ? (
          <FilterSelect
            name="band"
            label={t("amount")}
            value={filters.band}
            all={c("all")}
            options={VALUE_BANDS.map((value) => ({ value, label: enums(`valueBand.${value}`) }))}
          />
        ) : null}
        {board === "plans" ? (
          <FilterSelect
            name="waiting"
            label={t("waiting")}
            value={filters.waiting}
            all={c("all")}
            options={[{ value: "1", label: t("waitingOver7") }]}
          />
        ) : null}
      </FilterBar>
      {empty ? (
        <EmptyState title={filtered ? t("noMatch") : t("emptyTitle")}>
          {filtered ? t("noMatchBody") : t("emptyBody")}
        </EmptyState>
      ) : (
        content
      )}
    </>
  );
}
