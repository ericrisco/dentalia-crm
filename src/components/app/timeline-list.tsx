import { useTranslations } from "next-intl";
import Link from "next/link";
import { type Formatters } from "@/i18n/format";
import { planRef } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type TimelineItem } from "@/server/modules/timeline";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

/** One sentence per event, newest first, with who did it and when. */
export function TimelineList({
  items,
  format,
  olderHref,
  newerHref,
}: {
  items: TimelineItem[];
  format: Formatters;
  olderHref?: string;
  newerHref?: string;
}) {
  const t = useTranslations("timeline");
  const c = useTranslations("common");
  const text = useEventText(format);
  return (
    <div>
      <ol className="relative space-y-5 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border">
        {items.map((item) => (
          <li key={item.id} className="relative pl-7">
            <span
              aria-hidden
              className={cn(
                "absolute top-2 left-0 size-[11px] rounded-full border-2 border-surface",
                item.type === "note.clinical"
                  ? "bg-warning"
                  : item.type.startsWith("quote.") || item.type.startsWith("payment.")
                    ? "bg-accent"
                    : "bg-control",
              )}
            />
            <p>
              {item.planId ? (
                <Link href={`/plans/${item.planId}`} className="underline-offset-4 hover:underline">
                  {text(item)}
                </Link>
              ) : (
                text(item)
              )}
              {item.type === "note.clinical" ? (
                <Badge tone="warning" className="ml-2">
                  {item.payload.subjective ? t("subjective") : t("clinical")}
                </Badge>
              ) : null}
            </p>
            {item.body ? (
              <p className="mt-1 max-w-prose rounded-card bg-raised px-3 py-2 break-words whitespace-pre-wrap">
                {item.body}
              </p>
            ) : null}
            <p className="mt-0.5 text-sm text-muted">
              {format.dateTime(item.occurredAt)} · {item.actor ?? c("system")}
              {item.viaAgent ? ` · ${c("viaAgent")}` : ""}
            </p>
          </li>
        ))}
      </ol>
      {items.length === 0 ? <p className="text-muted">{t("empty")}</p> : null}
      {olderHref || newerHref ? (
        <div className="mt-5 flex gap-2">
          {newerHref ? (
            <Button asChild size="sm">
              <Link href={newerHref}>{t("newer")}</Link>
            </Button>
          ) : null}
          {olderHref ? (
            <Button asChild size="sm">
              <Link href={olderHref}>{t("older")}</Link>
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function useEventText(format: Formatters) {
  const t = useTranslations("timeline");
  const e = useTranslations("enums");
  /** Label of a stored value. Unknown values (from a newer version) are shown as they are. */
  const label = (group: string, value: unknown) => {
    const key = `${group}.${String(value)}` as never;
    return e.has(key) ? (e as (k: never) => string)(key) : String(value ?? "");
  };
  return ({ type, payload: p }: TimelineItem): string => {
    const ref = typeof p.number === "number" ? planRef(p.number) : "";
    const reason = (group: string) => (p.reason ? ` (${label(group, p.reason).toLowerCase()})` : "");
    const when = typeof p.startsAt === "string" ? format.dateTime(new Date(p.startsAt)) : "";
    const money = (value: unknown) => format.money(Number(value ?? 0));
    switch (type) {
      case "patient.created":
        return t("patientCreated");
      case "patient.status_changed":
        return t("patientStatus", { status: label("patientStatus", p.to).toLowerCase() });
      case "consent.granted":
        return t("consentGranted", { kind: label("consentKind", p.kind).toLowerCase() });
      case "consent.withdrawn":
        return t("consentWithdrawn", { kind: label("consentKind", p.kind).toLowerCase() });
      case "lead.created":
        return t("leadCreated", { source: label("leadSource", p.source) });
      case "lead.stage_changed":
        return t("leadStage", { stage: label("leadStage", p.to) }) + reason("leadLostReason");
      case "contact.logged":
        return (
          t("contact", {
            channel: label("channel", p.channel),
            outcome: label("contactOutcome", p.outcome).toLowerCase(),
          }) + (p.note ? `: ${String(p.note)}` : "")
        );
      case "appointment.booked":
        return t("visitBooked", { type: label("appointmentType", p.type), when });
      case "appointment.rescheduled":
        return t("visitMoved", { type: label("appointmentType", p.type), when });
      case "appointment.status_changed":
        return (
          t("visitStatus", {
            type: label("appointmentType", p.type),
            when,
            status: label("appointmentStatus", p.to).toLowerCase(),
          }) + reason("cancelReason")
        );
      case "plan.created":
        return t("planCreated", { ref, title: String(p.title ?? "") });
      case "plan.version_created":
        return t("planVersion", { ref, version: Number(p.version) });
      case "plan.stage_changed":
        return t("planStage", { ref, stage: label("planStage", p.to) }) + reason("planLostReason");
      case "quote.presented":
        return t("quotePresented", { ref, version: Number(p.version), amount: money(p.totalCents) });
      case "quote.accepted":
        return t(p.partial ? "quoteAcceptedPart" : "quoteAccepted", { ref, amount: money(p.acceptedCents) });
      case "treatment.line_done":
        return t("lineDone", {
          name: format.locale === "en" ? String(p.nameEn) : String(p.nameEs),
          tooth: p.tooth ? ` (${p.tooth})` : "",
        });
      case "payment.recorded":
        return t("payment", {
          amount: money(p.amountCents),
          method: label("paymentMethod", p.method).toLowerCase(),
        });
      case "payment.cancelled":
        return t("paymentCancelled", {
          amount: money(p.amountCents),
          method: label("paymentMethod", p.method).toLowerCase(),
          reason: String(p.reason),
        });
      case "financing.requested":
        return t("financingRequested", { lender: String(p.lender), amount: money(p.amountCents) });
      case "financing.status_changed":
        return t("financingStatus", {
          lender: String(p.lender),
          status: label("financingStatus", p.status).toLowerCase(),
        });
      case "recall.contacted":
        return t("recallContacted", {
          type: label("recallType", p.type).toLowerCase(),
          channel: label("channel", p.channel),
        });
      case "task.completed":
        return t("taskDone", { title: String(p.title) }) + (p.outcome ? `: ${String(p.outcome)}` : "");
      case "message.approved":
        return t("messageApproved", { channel: label("channel", p.channel), body: String(p.body ?? "") });
      case "note.commercial":
      case "note.clinical":
        return t("note");
      default:
        return type;
    }
  };
}
