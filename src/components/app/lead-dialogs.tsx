"use client";

import { PhoneCall, UserCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  assignLeadAction,
  convertLeadAction,
  logContactAction,
  moveLeadAction,
} from "@/app/(app)/leads/actions";
import { CHANNELS, CONTACT_OUTCOMES, LEAD_LOST_REASONS } from "@/lib/domain";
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
  useFormState,
} from "../ui/form";
import { PatientPicker } from "./patient-picker";

function ContactFields({ withDirection }: { withDirection?: boolean }) {
  const t = useTranslations("leads");
  const channels = useTranslations("enums.channel");
  const outcomes = useTranslations("enums.contactOutcome");
  const directions = useTranslations("enums.direction");
  const task = useTranslations("tasks");
  return (
    <>
      <FormGrid>
        <SelectField
          name="channel"
          label={task("channel")}
          options={CHANNELS.map((value) => ({ value, label: channels(value) }))}
        />
        <SelectField
          name="outcome"
          label={t("outcome")}
          options={CONTACT_OUTCOMES.map((value) => ({ value, label: outcomes(value) }))}
        />
      </FormGrid>
      {withDirection ? (
        <SelectField
          name="direction"
          label={t("direction")}
          options={(["outbound", "inbound"] as const).map((value) => ({ value, label: directions(value) }))}
        />
      ) : null}
    </>
  );
}

export function LogContact({ leadId, primary }: { leadId: string; primary?: boolean }) {
  const t = useTranslations("leads");
  const c = useTranslations("common");
  return (
    <Dialog
      title={t("logContact")}
      description={t("logContactHint")}
      trigger={
        <Button variant={primary ? "primary" : "secondary"}>
          <PhoneCall aria-hidden /> {t("logContact")}
        </Button>
      }
    >
      <ActionForm action={logContactAction.bind(null, leadId)} success={t("contactLogged")}>
        <ContactFields withDirection />
        <TextareaField name="note" label={t("note")} optional maxLength={500} />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

/** Dialog behind a move that needs one more fact: how the contact went, or why the lead was lost. */
export function MoveLeadDialog({
  leadId,
  name,
  stage,
  open,
  onOpenChange,
}: {
  leadId: string;
  name: string;
  stage: "contacted" | "lost";
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("leads");
  const c = useTranslations("common");
  const reasons = useTranslations("enums.leadLostReason");
  return (
    <Dialog
      title={stage === "lost" ? t("markLost") : t("logContact")}
      description={name}
      open={open}
      onOpenChange={onOpenChange}
    >
      <ActionForm action={moveLeadAction.bind(null, leadId)} success={t("moved")}>
        <input type="hidden" name="stage" value={stage} />
        {stage === "lost" ? (
          <>
            <SelectField
              name="lostReason"
              label={t("lostReason")}
              placeholder={t("chooseSource")}
              options={LEAD_LOST_REASONS.map((value) => ({ value, label: reasons(value) }))}
            />
            <TextareaField name="lostNote" label={t("lostNote")} optional maxLength={500} />
          </>
        ) : (
          <ContactFields />
        )}
        <FormFooter>
          <SubmitButton>{stage === "lost" ? t("markLost") : c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function MarkLost({ leadId, name }: { leadId: string; name: string }) {
  const t = useTranslations("leads");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        {t("markLost")}
      </Button>
      <MoveLeadDialog leadId={leadId} name={name} stage="lost" open={open} onOpenChange={setOpen} />
    </>
  );
}

function DuplicateConfirm() {
  const { state } = useFormState();
  const t = useTranslations("leads");
  return state.status === "error" && state.code === "duplicate_patient" ? (
    <CheckboxField name="confirmDuplicate" label={t("convertDuplicate")} />
  ) : null;
}

export function ConvertLead({ leadId, name, primary }: { leadId: string; name: string; primary?: boolean }) {
  const t = useTranslations("leads");
  const [firstName = "", ...rest] = name.split(/\s+/);
  return (
    <Dialog
      title={t("convert")}
      description={t("convertHint")}
      trigger={
        <Button variant={primary ? "primary" : "secondary"}>
          <UserCheck aria-hidden /> {t("convert")}
        </Button>
      }
    >
      <ActionForm action={convertLeadAction.bind(null, leadId)}>
        <FormGrid>
          <TextField name="firstName" label={t("firstName")} defaultValue={firstName} maxLength={80} />
          <TextField name="lastName" label={t("lastName")} defaultValue={rest.join(" ")} maxLength={120} />
        </FormGrid>
        <DuplicateConfirm />
        <PatientPicker name="patientId" label={t("convertExisting")} optional />
        <FormFooter>
          <SubmitButton>{t("convert")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function AssignLead({
  leadId,
  ownerId,
  staff,
}: {
  leadId: string;
  ownerId: string | null;
  staff: { id: string; name: string }[];
}) {
  const t = useTranslations("leads");
  const c = useTranslations("common");
  return (
    <Dialog
      title={t("assign")}
      trigger={
        <Button variant="link" size="inline">
          {c("edit")}
        </Button>
      }
    >
      <ActionForm action={assignLeadAction.bind(null, leadId)} success={t("assigned")}>
        <SelectField
          name="ownerId"
          label={t("owner")}
          optional
          placeholder={c("unassigned")}
          defaultValue={ownerId ?? ""}
          options={staff.map((user) => ({ value: user.id, label: user.name }))}
        />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}
