"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { consentAction, noteAction, patientStatusAction, recallAction } from "@/app/(app)/patients/actions";
import { CHANNELS, CONSENT_KINDS, type ConsentKind, type NoteKind, RECALL_TYPES } from "@/lib/domain";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import {
  ActionButton,
  ActionForm,
  CheckboxField,
  FormFooter,
  FormGrid,
  SelectField,
  SubmitButton,
  TextareaField,
  TextField,
} from "../ui/form";

export function NoteForm({ patientId, kinds }: { patientId: string; kinds: NoteKind[] }) {
  const t = useTranslations("patients");
  const c = useTranslations("common");
  const names = useTranslations("enums.noteKind");
  const [kind, setKind] = useState<NoteKind>(kinds[0]!);
  return (
    <ActionForm action={noteAction.bind(null, patientId)} success={t("noteAdded")} reset>
      <input type="hidden" name="kind" value={kind} />
      {kinds.length > 1 ? (
        <div
          role="group"
          aria-label={t("noteKind")}
          className="flex w-fit rounded-control border border-control p-0.5"
        >
          {kinds.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === kind}
              onClick={() => setKind(value)}
              className={cn(
                "h-10 rounded-[5px] px-4",
                value === kind ? "bg-active font-medium" : "text-muted",
              )}
            >
              {names(value)}
            </button>
          ))}
        </div>
      ) : null}
      <TextareaField
        name="body"
        label={kind === "clinical" ? t("clinicalNote") : t("commercialNote")}
        hint={kind === "clinical" ? t("clinicalNoteHint") : t("commercialNoteHint")}
        rows={3}
        maxLength={5000}
      />
      {kind === "clinical" ? (
        <CheckboxField name="isSubjective" label={t("subjective")} hint={t("subjectiveHint")} />
      ) : null}
      <SubmitButton variant="secondary">{c("add")}</SubmitButton>
    </ActionForm>
  );
}

export function ConsentRow({
  patientId,
  kind,
  granted,
  since,
  canWrite,
}: {
  patientId: string;
  kind: ConsentKind;
  granted: boolean;
  since: string | null;
  canWrite: boolean;
}) {
  const t = useTranslations("patients");
  const kinds = useTranslations("enums.consentKind");
  const channels = useTranslations("enums.channel");
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div>
        <p className="font-medium">{kinds(kind)}</p>
        <p className="text-sm text-muted">
          {since
            ? granted
              ? t("consentSince", { date: since })
              : t("consentWithdrawn", { date: since })
            : t("consentNever")}
        </p>
      </div>
      {canWrite ? (
        <Dialog
          title={granted ? t("withdrawConsent") : t("recordConsent")}
          description={kinds(kind)}
          trigger={<Button size="sm">{granted ? t("withdrawConsent") : t("recordConsent")}</Button>}
        >
          <ActionForm action={consentAction.bind(null, patientId)} success={t("consentSaved")}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="granted" value={granted ? "" : "on"} />
            <TextareaField
              name="wording"
              label={t("wording")}
              hint={t("wordingHint")}
              rows={3}
              maxLength={600}
              defaultValue={
                granted
                  ? t("withdrawWording", { kind: kinds(kind) })
                  : t("grantWording", { kind: kinds(kind) })
              }
            />
            <SelectField
              name="channel"
              label={t("consentChannel")}
              defaultValue="in_person"
              options={CHANNELS.map((value) => ({ value, label: channels(value) }))}
            />
            <FormFooter>
              <SubmitButton>{granted ? t("withdrawConsent") : t("recordConsent")}</SubmitButton>
            </FormFooter>
          </ActionForm>
        </Dialog>
      ) : null}
    </li>
  );
}
export const CONSENT_ORDER = CONSENT_KINDS;

export function RecallDialog({
  patientId,
  initial,
}: {
  patientId: string;
  initial?: { type: string; intervalMonths: number; dueOn: string; isActive: boolean };
}) {
  const t = useTranslations("patients");
  const c = useTranslations("common");
  const types = useTranslations("enums.recallType");
  return (
    <Dialog
      title={t("recallTitle")}
      trigger={
        <Button size={initial ? "inline" : "sm"} variant={initial ? "link" : "secondary"}>
          {initial ? c("edit") : c("add")}
        </Button>
      }
    >
      <ActionForm action={recallAction.bind(null, patientId)} success={c("saved")}>
        {initial ? (
          <input type="hidden" name="type" value={initial.type} />
        ) : (
          <SelectField
            name="type"
            label={t("recallType")}
            options={RECALL_TYPES.map((value) => ({ value, label: types(value) }))}
          />
        )}
        <FormGrid>
          <TextField
            name="intervalMonths"
            type="number"
            min={1}
            max={60}
            inputMode="numeric"
            label={t("recallInterval")}
            defaultValue={initial?.intervalMonths ?? 6}
          />
          <TextField name="dueOn" type="date" label={t("recallDue")} defaultValue={initial?.dueOn} />
        </FormGrid>
        <CheckboxField name="isActive" label={t("recallActive")} defaultChecked={initial?.isActive ?? true} />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function ArchivePatient({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const t = useTranslations("patients");
  if (archived) {
    return (
      <ActionButton
        action={patientStatusAction.bind(null, id)}
        hidden={{ status: "active" }}
        success={t("restored")}
      >
        {t("restore")}
      </ActionButton>
    );
  }
  return (
    <Dialog
      title={t("archiveTitle", { name })}
      description={t("archiveBody")}
      trigger={<Button variant="danger">{t("archive")}</Button>}
    >
      <ActionForm action={patientStatusAction.bind(null, id)} success={t("archived")}>
        <input type="hidden" name="status" value="archived" />
        <FormFooter>
          <SubmitButton variant="danger">{t("archive")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}
