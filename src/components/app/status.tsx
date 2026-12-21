import { useTranslations } from "next-intl";
import { type AppointmentStatus, type LeadStage, type PlanStage, type VersionStatus } from "@/lib/domain";
import { Badge, type Tone } from "../ui/badge";

const LEAD: Record<LeadStage, Tone> = {
  new: "accent",
  contacted: "neutral",
  visit_booked: "neutral",
  attended: "neutral",
  converted: "positive",
  lost: "outline",
};
const PLAN: Record<PlanStage, Tone> = {
  draft: "outline",
  presented: "accent",
  negotiation: "accent",
  accepted: "positive",
  financing_pending: "warning",
  in_treatment: "positive",
  finished: "neutral",
  rejected: "outline",
  expired: "outline",
};
const VISIT: Record<AppointmentStatus, Tone> = {
  booked: "accent",
  confirmed: "positive",
  attended: "neutral",
  cancelled: "outline",
  late_cancelled: "warning",
  no_show: "negative",
};
const VERSION: Record<VersionStatus, Tone> = {
  draft: "outline",
  presented: "accent",
  accepted: "positive",
  superseded: "outline",
  rejected: "outline",
};

export function LeadStageBadge({ stage }: { stage: LeadStage }) {
  return <Badge tone={LEAD[stage]}>{useTranslations("enums.leadStage")(stage)}</Badge>;
}
export function PlanStageBadge({ stage }: { stage: PlanStage }) {
  return <Badge tone={PLAN[stage]}>{useTranslations("enums.planStage")(stage)}</Badge>;
}
export function VisitStatusBadge({ status }: { status: AppointmentStatus }) {
  return <Badge tone={VISIT[status]}>{useTranslations("enums.appointmentStatus")(status)}</Badge>;
}
export function VersionBadge({ status }: { status: VersionStatus }) {
  return <Badge tone={VERSION[status]}>{useTranslations("enums.versionStatus")(status)}</Badge>;
}
