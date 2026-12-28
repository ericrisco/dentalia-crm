"use client";

import { Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import * as actions from "@/app/(app)/plans/actions";
import { CHANNELS, PAYMENT_METHODS, PLAN_LOST_REASONS } from "@/lib/domain";
import { type FormState } from "@/lib/form-state";
import { amountInput, formatMoney } from "@/lib/money";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import {
  ActionForm,
  CheckboxField,
  FormFooter,
  FormGrid,
  SelectField,
  SubmitButton,
  TextareaField,
  TextField,
  useErrorText,
  useFormState,
} from "../ui/form";
import { useToast } from "../ui/toast";

const EVIDENCE = ["signature_on_paper", "checkbox_in_clinic", "email_reply", "deposit_paid"] as const;
type Person = { id: string; name: string };

export function PresentQuote({
  planId,
  amount,
  presenterId,
  staff,
}: {
  planId: string;
  amount: string;
  presenterId: string;
  staff: Person[];
}) {
  const t = useTranslations("plans");
  const c = useTranslations("common");
  const reasons = useTranslations("enums.planLostReason");
  return (
    <Dialog
      title={t("present")}
      description={t("presentHint", { amount })}
      trigger={<Button variant="primary">{t("present")}</Button>}
    >
      <ActionForm action={actions.presentAction.bind(null, planId)} success={t("presented")}>
        <SelectField
          name="presenterId"
          label={t("coordinator")}
          defaultValue={presenterId}
          options={staff.map((user) => ({ value: user.id, label: user.name }))}
        />
        <SelectField
          name="objection"
          label={t("objection")}
          hint={t("objectionHint")}
          optional
          placeholder={c("none")}
          options={PLAN_LOST_REASONS.map((value) => ({ value, label: reasons(value) }))}
        />
        <CheckboxField
          name="decisionMakerPresent"
          label={t("decisionMaker")}
          hint={t("decisionMakerHint")}
          defaultChecked
        />
        <TextField
          name="nextFollowupOn"
          type="date"
          label={t("nextFollowup")}
          hint={t("nextFollowupHint")}
          optional
        />
        <FormFooter>
          <SubmitButton>{t("presentAction")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export interface AcceptAlternative {
  id: string;
  label: string;
  title: string;
  isActive: boolean;
  lines: { id: string; name: string; cents: number }[];
}

/** Records the patient's decision: which alternative, which treatments, and what proves it. */
export function AcceptQuote({
  planId,
  alternatives,
  patientName,
  currency,
  open,
  onOpenChange,
  trigger,
}: {
  planId: string;
  alternatives: AcceptAlternative[];
  patientName: string;
  currency: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
}) {
  const t = useTranslations("plans");
  return (
    <Dialog
      title={t("accept")}
      description={t("acceptHint")}
      open={open}
      onOpenChange={onOpenChange}
      trigger={trigger}
    >
      <AcceptForm planId={planId} alternatives={alternatives} patientName={patientName} currency={currency} />
    </Dialog>
  );
}

function AcceptForm({
  planId,
  alternatives,
  patientName,
  currency,
}: {
  planId: string;
  alternatives: AcceptAlternative[];
  patientName: string;
  currency: string;
}) {
  const t = useTranslations("plans");
  const e = useTranslations("errors");
  const evidence = useTranslations("enums.evidence");
  const channels = useTranslations("enums.channel");
  const locale = useLocale();
  const [alternativeId, setAlternative] = useState(
    (alternatives.find((a) => a.isActive) ?? alternatives[0])?.id ?? "",
  );
  const lines = alternatives.find((a) => a.id === alternativeId)?.lines ?? [];
  const [skipped, setSkipped] = useState<string[]>([]);
  const total = lines.filter((line) => !skipped.includes(line.id)).reduce((sum, line) => sum + line.cents, 0);
  return (
    <ActionForm action={actions.acceptAction.bind(null, planId)} success={t("accepted")}>
      {alternatives.length > 1 ? (
        <SelectField
          name="alternativeId"
          label={t("alternative")}
          value={alternativeId}
          onChange={(event) => {
            setAlternative(event.target.value);
            setSkipped([]);
          }}
          options={alternatives.map((a) => ({ value: a.id, label: `${a.label}. ${a.title}` }))}
        />
      ) : (
        <input type="hidden" name="alternativeId" value={alternativeId} />
      )}
      <fieldset>
        <legend className="mb-1 font-medium">{t("acceptedTreatments")}</legend>
        <ul className="max-h-64 divide-y divide-rule overflow-y-auto rounded-card border border-border">
          {lines.map((line) => (
            <li key={line.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2">
                <input
                  type="checkbox"
                  name="lineIds[]"
                  value={line.id}
                  checked={!skipped.includes(line.id)}
                  onChange={(event) =>
                    setSkipped(
                      event.target.checked ? skipped.filter((id) => id !== line.id) : [...skipped, line.id],
                    )
                  }
                  className="size-5 shrink-0 accent-primary"
                />
                <span className="flex-1">{line.name}</span>
                <span>{formatMoney(line.cents, locale, currency)}</span>
              </label>
            </li>
          ))}
        </ul>
        <LineError text={e("nothing_accepted")} />
        <p className="mt-2 flex justify-between px-3 font-medium" aria-live="polite">
          <span>{t("acceptedTotal")}</span> <span>{formatMoney(total, locale, currency)}</span>
        </p>
      </fieldset>
      <FormGrid>
        <SelectField
          name="evidence"
          label={t("evidence")}
          options={EVIDENCE.map((value) => ({ value, label: evidence(value) }))}
        />
        <SelectField
          name="channel"
          label={t("acceptChannel")}
          defaultValue="in_person"
          options={CHANNELS.map((value) => ({ value, label: channels(value) }))}
        />
      </FormGrid>
      <TextField
        name="signerName"
        label={t("signer")}
        hint={t("signerHint")}
        defaultValue={patientName}
        maxLength={120}
      />
      <FormFooter>
        <SubmitButton>{t("acceptAction")}</SubmitButton>
      </FormFooter>
    </ActionForm>
  );
}

function LineError({ text }: { text: string }) {
  const { state } = useFormState();
  return state.status === "error" && state.fields?.lineIds ? (
    <p role="alert" className="mt-1 text-sm font-medium text-negative">
      {text}
    </p>
  ) : null;
}

export function RejectQuote({
  planId,
  open,
  onOpenChange,
  trigger,
}: {
  planId: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
}) {
  const t = useTranslations("plans");
  const reasons = useTranslations("enums.planLostReason");
  return (
    <Dialog
      title={t("reject")}
      description={t("rejectHint")}
      open={open}
      onOpenChange={onOpenChange}
      trigger={trigger}
    >
      <ActionForm action={actions.movePlanAction.bind(null, planId)} success={t("rejected")}>
        <input type="hidden" name="stage" value="rejected" />
        <SelectField
          name="lostReason"
          label={t("lostReason")}
          placeholder={t("chooseReason")}
          options={PLAN_LOST_REASONS.map((value) => ({ value, label: reasons(value) }))}
        />
        <TextareaField name="lostNote" label={t("lostNote")} optional maxLength={500} />
        <FormFooter>
          <SubmitButton>{t("reject")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function EditPlan({
  planId,
  values,
  dentists,
  staff,
}: {
  planId: string;
  values: {
    title: string;
    dentistId: string;
    presenterId: string | null;
    validUntil: string | null;
    paymentTerms: string | null;
  };
  dentists: Person[];
  staff: Person[];
}) {
  const t = useTranslations("plans");
  const c = useTranslations("common");
  return (
    <Dialog title={t("editDetails")} trigger={<Button>{t("editDetails")}</Button>}>
      <ActionForm action={actions.updatePlanAction.bind(null, planId)} success={c("saved")}>
        <TextField name="title" label={t("title")} defaultValue={values.title} maxLength={120} />
        <SelectField
          name="dentistId"
          label={t("dentist")}
          defaultValue={values.dentistId}
          options={dentists.map((user) => ({ value: user.id, label: user.name }))}
        />
        <SelectField
          name="presenterId"
          label={t("coordinator")}
          optional
          placeholder={c("unassigned")}
          defaultValue={values.presenterId ?? ""}
          options={staff.map((user) => ({ value: user.id, label: user.name }))}
        />
        <TextField
          name="validUntil"
          type="date"
          label={t("validUntil")}
          defaultValue={values.validUntil ?? ""}
        />
        <TextareaField
          name="paymentTerms"
          label={t("paymentTerms")}
          hint={t("paymentTermsHint")}
          optional
          defaultValue={values.paymentTerms ?? ""}
          maxLength={500}
        />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function NameDialog({
  action,
  title,
  label,
  hint,
  initial,
  hidden,
  trigger,
}: {
  action: "alternative" | "phase";
  title: string;
  label: string;
  hint?: string;
  initial?: string;
  hidden: { planId: string; alternativeId?: string; phaseId?: string };
  trigger: ReactNode;
}) {
  const c = useTranslations("common");
  const run =
    action === "alternative"
      ? actions.addAlternativeAction.bind(null, hidden.planId)
      : actions.savePhaseAction.bind(null, hidden.planId);
  return (
    <Dialog title={title} trigger={trigger}>
      <ActionForm action={run} success={c("saved")}>
        {hidden.alternativeId ? (
          <input type="hidden" name="alternativeId" value={hidden.alternativeId} />
        ) : null}
        {hidden.phaseId ? <input type="hidden" name="phaseId" value={hidden.phaseId} /> : null}
        <TextField
          name={action === "alternative" ? "title" : "name"}
          label={label}
          hint={hint}
          defaultValue={initial}
          maxLength={80}
          autoFocus
        />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function FollowupDate({ planId, value }: { planId: string; value: string | null }) {
  const t = useTranslations("plans");
  const c = useTranslations("common");
  return (
    <Dialog
      title={t("nextFollowup")}
      trigger={
        <Button variant="link" size="inline">
          {value ? c("edit") : t("setDate")}
        </Button>
      }
    >
      <ActionForm action={actions.followupAction.bind(null, planId)} success={c("saved")}>
        <TextField
          name="nextFollowupOn"
          type="date"
          label={t("nextFollowup")}
          defaultValue={value ?? ""}
          autoFocus
        />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function RecordPayment({
  planId,
  today,
  pending,
}: {
  planId: string;
  today: string;
  pending: number;
}) {
  const t = useTranslations("plans");
  const c = useTranslations("common");
  const methods = useTranslations("enums.paymentMethod");
  const locale = useLocale();
  return (
    <Dialog
      title={t("recordPayment")}
      description={t("paymentHint")}
      trigger={<Button size="sm">{t("recordPayment")}</Button>}
    >
      <ActionForm action={actions.paymentAction.bind(null, planId)} success={t("paymentSaved")}>
        <FormGrid>
          <TextField
            name="amount"
            label={t("amount")}
            inputMode="decimal"
            defaultValue={pending > 0 ? amountInput(pending, locale) : ""}
          />
          <SelectField
            name="method"
            label={t("method")}
            options={PAYMENT_METHODS.map((value) => ({ value, label: methods(value) }))}
          />
          <TextField name="receivedOn" type="date" label={t("receivedOn")} defaultValue={today} max={today} />
          <TextField name="note" label={c("note")} optional maxLength={200} />
        </FormGrid>
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function CancelPayment({
  paymentId,
  date,
  method,
  amount,
}: {
  paymentId: string;
  date: string;
  method: string;
  amount: string;
}) {
  const t = useTranslations("plans");
  const toast = useToast();
  const errorText = useErrorText();
  // Already cancelled by somebody else: the refreshed row drops this dialog, so say it before that happens.
  const cancel = async (state: FormState, data: FormData) => {
    const result = await actions.cancelPaymentAction(paymentId, state, data);
    if (result.status === "error" && result.code === "payment_cancelled")
      toast(errorText(result) ?? "", "negative");
    return result;
  };
  return (
    <Dialog
      title={t("cancelPayment")}
      description={t("cancelPaymentHint")}
      trigger={
        <Button size="sm" variant="ghost" aria-label={t("cancelPaymentOf", { amount, date })}>
          {t("cancelPayment")}
        </Button>
      }
    >
      <ActionForm action={cancel} success={t("paymentCancelled")}>
        <p>
          {date} <span className="text-muted">· {method}</span> · {amount}
        </p>
        <TextareaField name="reason" label={t("cancelReason")} maxLength={500} />
        <FormFooter>
          <SubmitButton variant="danger">{t("cancelPayment")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function RequestFinancing({ planId, pending }: { planId: string; pending: number }) {
  const t = useTranslations("plans");
  const locale = useLocale();
  const c = useTranslations("common");
  return (
    <Dialog
      title={t("financing")}
      description={t("financingHint")}
      trigger={<Button size="sm">{c("add")}</Button>}
    >
      <ActionForm action={actions.financingAction.bind(null, planId)} success={t("financingSaved")}>
        <FormGrid>
          <TextField name="lender" label={t("lender")} maxLength={80} />
          <TextField name="contractNumber" label={t("contractNumber")} optional maxLength={60} />
          <TextField
            name="amount"
            label={t("amount")}
            inputMode="decimal"
            defaultValue={pending > 0 ? amountInput(pending, locale) : ""}
          />
          <TextField
            name="termMonths"
            type="number"
            min={1}
            max={120}
            label={t("termMonths")}
            defaultValue={12}
          />
          <TextField
            name="clinicFee"
            label={t("clinicFee")}
            hint={t("clinicFeeHint")}
            inputMode="decimal"
            optional
            placeholder="0"
          />
        </FormGrid>
        <CheckboxField
          name="linkedCredit"
          label={t("linkedCredit")}
          hint={t("linkedCreditHint")}
          defaultChecked
        />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function EditSchedule({
  planId,
  items,
  accepted,
  currency,
  today,
}: {
  planId: string;
  items: { label: string; amountCents: number; dueOn: string }[];
  accepted: number;
  currency: string;
  today: string;
}) {
  const t = useTranslations("plans");
  const c = useTranslations("common");
  return (
    <Dialog
      wide
      title={t("schedule")}
      description={t("scheduleHint")}
      trigger={<Button size="sm">{items.length ? c("edit") : t("scheduleCustom")}</Button>}
    >
      <ActionForm action={actions.scheduleAction.bind(null, planId)} success={c("saved")}>
        <ScheduleRows items={items} accepted={accepted} currency={currency} today={today} />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

function ScheduleRows({
  items,
  accepted,
  currency,
  today,
}: {
  items: { label: string; amountCents: number; dueOn: string }[];
  accepted: number;
  currency: string;
  today: string;
}) {
  const t = useTranslations("plans");
  const c = useTranslations("common");
  const locale = useLocale();
  const [rows, setRows] = useState(() =>
    items.length
      ? items.map((item, key) => ({ key, label: item.label, cents: item.amountCents, dueOn: item.dueOn }))
      : [{ key: 0, label: "", cents: accepted, dueOn: today }],
  );
  const [next, setNext] = useState(items.length + 1);
  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <div
          key={row.key}
          className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_140px_170px_44px]"
        >
          <TextField name="label" label={t("concept")} defaultValue={row.label} maxLength={80} />
          <TextField
            name="amount"
            label={t("amount")}
            inputMode="decimal"
            defaultValue={row.cents ? amountInput(row.cents, locale) : ""}
          />
          <TextField name="dueOn" type="date" label={t("dueOn")} defaultValue={row.dueOn} />
          <Button
            variant="ghost"
            size="icon"
            disabled={rows.length === 1}
            onClick={() => setRows(rows.filter((r) => r !== row))}
            aria-label={`${c("remove")} ${index + 1}`}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          size="sm"
          onClick={() => {
            setRows([...rows, { key: next, label: "", cents: 0, dueOn: today }]);
            setNext(next + 1);
          }}
        >
          <Plus aria-hidden /> {t("addPayment")}
        </Button>
        <p className="text-muted">{t("mustAddUp", { amount: formatMoney(accepted, locale, currency) })}</p>
      </div>
    </div>
  );
}
