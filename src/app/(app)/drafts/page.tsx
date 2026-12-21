import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LinkTabs } from "@/components/app/filters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, Facts, PageHeader, Panel } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { fullName, planRef } from "@/lib/format";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { type DraftRow, listDrafts, pendingDraftCount } from "@/server/modules/drafts";
import { DecideDraft, SendYourself } from "./draft-actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("drafts") };
}

type Payload = {
  name?: string;
  phone?: string;
  email?: string;
  source?: string;
  interest?: string;
  message?: string;
  title?: string;
  detail?: string;
  dueOn?: string;
  assignee?: string;
  channel?: string;
  body?: string;
  move?: { stage: string; lostReason?: string };
};

export default async function DraftsPage({ searchParams }: PageProps<"/drafts">) {
  const ctx = await requirePage("drafts:review");
  const view = (await searchParams).view === "decided" ? "decided" : "pending";
  const [t, nav, enums, format, drafts, pending] = await Promise.all([
    getTranslations("drafts"),
    getTranslations("nav"),
    getTranslations("enums"),
    formatters(ctx),
    listDrafts(ctx, view),
    pendingDraftCount(ctx),
  ]);
  const c = await getTranslations("common");
  const facts = (row: DraftRow): [string, string | null | undefined][] => {
    const p = row.draft.payload as Payload;
    switch (row.draft.kind) {
      case "lead":
        return [
          [c("name"), p.name],
          [c("phone"), p.phone],
          [c("email"), p.email],
          [t("source"), p.source ? enums(`leadSource.${p.source}` as never) : null],
          [t("asked"), p.message],
        ];
      case "task":
        return [
          [t("task"), p.title],
          [t("due"), p.dueOn ? format.day(p.dueOn) : null],
          [
            t("forRole"),
            p.assignee?.startsWith("role:") ? enums(`role.${p.assignee.slice(5)}` as never) : null,
          ],
          [t("detail"), p.detail],
        ];
      case "stage_change": {
        const group = row.draft.planId ? "plan" : "lead";
        return [
          [t("newStage"), p.move ? enums(`${group}Stage.${p.move.stage}` as never) : null],
          [
            t("reason"),
            p.move?.lostReason ? enums(`${group}LostReason.${p.move.lostReason}` as never) : null,
          ],
        ];
      }
      case "message":
        return [[t("channel"), p.channel ? enums(`channel.${p.channel}` as never) : null]];
    }
  };
  return (
    <>
      <PageHeader title={nav("drafts")} subtitle={t("subtitle")} />
      <LinkTabs
        label={nav("drafts")}
        tabs={[
          { href: "/drafts", label: t("pending"), count: pending, active: view === "pending" },
          { href: "/drafts?view=decided", label: t("decided"), active: view === "decided" },
        ]}
      />
      {drafts.length === 0 ? (
        <EmptyState
          title={view === "pending" ? t("emptyTitle") : t("decidedEmpty")}
          action={
            can(ctx, "tokens:manage") && view === "pending" ? (
              <Button asChild>
                <Link href="/settings/agents">{t("connect")}</Link>
              </Button>
            ) : undefined
          }
        >
          {t("emptyBody")}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
          {drafts.map((row) => {
            const { draft, lead, patient, plan } = row;
            const about =
              plan && draft.planId
                ? { href: `/plans/${draft.planId}`, name: `${planRef(plan.number)} · ${plan.title}` }
                : patient && draft.patientId
                  ? { href: `/patients/${draft.patientId}`, name: fullName(patient) }
                  : lead && draft.leadId
                    ? { href: `/leads/${draft.leadId}`, name: lead.name }
                    : null;
            const payload = draft.payload as Payload;
            const person = patient ?? lead;
            return (
              <li key={draft.id}>
                <Panel>
                  <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{enums(`draftKind.${draft.kind}`)}</p>
                      {about ? (
                        <Link href={about.href} className="text-accent underline underline-offset-4">
                          {about.name}
                        </Link>
                      ) : null}
                    </div>
                    {draft.status === "pending" ? (
                      <span className="text-sm text-muted">{format.dateTime(draft.createdAt)}</span>
                    ) : (
                      <Badge tone={draft.status === "approved" ? "positive" : "outline"}>
                        {t(`status.${draft.status}`)}
                      </Badge>
                    )}
                  </div>
                  <p className="mb-3 rounded-card bg-raised px-4 py-3">
                    <span className="block text-sm text-muted">{t("why", { agent: row.token })}</span>
                    {draft.summary}
                  </p>
                  <Facts items={facts(row).filter(([, value]) => value)} className="mb-4" />
                  {draft.status === "pending" ? (
                    <DecideDraft id={draft.id} body={draft.kind === "message" ? payload.body : undefined} />
                  ) : (
                    <>
                      {draft.kind === "message" ? (
                        <p className="mb-3 whitespace-pre-wrap">{payload.body}</p>
                      ) : null}
                      {draft.kind === "message" && draft.status === "approved" ? (
                        <SendYourself
                          channel={payload.channel ?? ""}
                          body={payload.body ?? ""}
                          phone={person?.phone ?? null}
                          email={person?.email ?? null}
                        />
                      ) : null}
                      <p className="mt-3 text-sm text-muted">
                        {t("decidedBy", {
                          name: row.decidedBy ?? "",
                          date: format.dateTime(draft.decidedAt),
                        })}
                        {draft.editedByHuman ? ` · ${t("edited")}` : ""}
                        {draft.decisionNote ? ` · ${draft.decisionNote}` : ""}
                      </p>
                    </>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
