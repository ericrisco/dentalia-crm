"use client";

import { useTranslations } from "next-intl";
import { type ComponentProps, useId, useState } from "react";
import { ActionButton } from "@/components/ui/form";
import { CANCEL_REASONS } from "@/lib/domain";
import { type FormState } from "@/lib/form-state";
import { cn } from "@/lib/utils";

/**
 * Why a visit is cancelled, chosen before the press. It starts empty: no reason is today's one press. Where no
 * label sits beside it, `empty` names the empty choice so the closed select says what it is for.
 */
export function CancelReasonSelect({
  value,
  onChange,
  empty,
  className,
  ...props
}: { value: string; onChange: (value: string) => void; empty?: string } & Omit<
  ComponentProps<"select">,
  "value" | "onChange" | "name"
>) {
  const reasons = useTranslations("enums.cancelReason");
  return (
    <select
      name="reason"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn("control w-auto pr-8", className)}
      {...props}
    >
      <option value="">{empty}</option>
      {CANCEL_REASONS.map((reason) => (
        <option key={reason} value={reason}>
          {reasons(reason)}
        </option>
      ))}
    </select>
  );
}

/** The cancel buttons of a visit page, with the optional reason they send along. */
export function CancelVisit({
  statuses,
  action,
}: {
  statuses: ("cancelled" | "late_cancelled")[];
  action: (state: FormState, data: FormData) => Promise<FormState>;
}) {
  const t = useTranslations("agenda");
  const names = useTranslations("enums.appointmentStatus");
  const id = useId();
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="text-sm text-muted">
        {t("cancelReasonLabel")}
      </label>
      <CancelReasonSelect id={id} value={reason} onChange={setReason} />
      {statuses.map((status) => (
        <ActionButton
          key={status}
          action={action}
          hidden={{ status, reason }}
          success={t("statusSaved", { status: names(status).toLowerCase() })}
          variant="ghost"
        >
          {t(`actions.${status}`)}
        </ActionButton>
      ))}
    </div>
  );
}
