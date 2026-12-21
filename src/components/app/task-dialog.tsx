"use client";

import { CalendarClock, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { createTaskAction, postponeTaskAction } from "@/app/(app)/tasks/actions";
import { CHANNELS, type Role } from "@/lib/domain";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import {
  ActionForm,
  FormFooter,
  FormGrid,
  SelectField,
  SubmitButton,
  TextareaField,
  TextField,
} from "../ui/form";
import { PatientPicker } from "./patient-picker";

const QUEUES: Role[] = ["receptionist", "coordinator", "hygienist", "dentist", "manager"];

export function NewTask({
  staff,
  me,
  today,
  subject,
  primary,
}: {
  staff: { id: string; name: string }[];
  me: string;
  today: string;
  subject?: { patientId?: string; leadId?: string; planId?: string };
  primary?: boolean;
}) {
  const t = useTranslations("tasks");
  const c = useTranslations("common");
  const roles = useTranslations("enums.role");
  const channels = useTranslations("enums.channel");
  return (
    <Dialog
      title={t("new")}
      trigger={
        <Button variant={primary ? "primary" : "secondary"} size={primary ? "md" : "sm"}>
          <Plus aria-hidden /> {t("new")}
        </Button>
      }
    >
      <ActionForm action={createTaskAction} success={t("created")}>
        <TextField name="title" label={t("title")} maxLength={160} autoFocus />
        <FormGrid>
          <TextField name="dueOn" type="date" label={t("dueOn")} defaultValue={today} />
          <SelectField
            name="channel"
            label={t("channel")}
            optional
            placeholder={t("noChannel")}
            options={CHANNELS.map((value) => ({ value, label: channels(value) }))}
          />
        </FormGrid>
        <SelectField
          name="assignee"
          label={t("assignee")}
          defaultValue={me}
          options={[
            ...staff.map((user) => ({
              value: user.id,
              label: user.id === me ? `${user.name} (${c("you").toLowerCase()})` : user.name,
            })),
            ...QUEUES.map((role) => ({
              value: `role:${role}`,
              label: t("assigneeRole", { role: roles(role) }),
            })),
          ]}
        />
        {subject ? (
          Object.entries(subject).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))
        ) : (
          <PatientPicker name="patientId" label={t("subject")} optional />
        )}
        <TextareaField name="detail" label={t("detail")} hint={t("detailHint")} optional maxLength={1000} />
        <FormFooter>
          <SubmitButton>{c("add")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function PostponeTask({ id, title, dueOn }: { id: string; title: string; dueOn: string }) {
  const t = useTranslations("tasks");
  const c = useTranslations("common");
  return (
    <Dialog
      title={t("postpone")}
      description={title}
      trigger={
        <Button variant="ghost" size="icon" aria-label={`${t("postpone")}: ${title}`}>
          <CalendarClock aria-hidden />
        </Button>
      }
    >
      <ActionForm action={postponeTaskAction.bind(null, id)} success={t("postponed")}>
        <TextField name="dueOn" type="date" label={t("dueOn")} defaultValue={dueOn} autoFocus />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}
