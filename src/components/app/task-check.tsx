"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { completeTaskAction } from "@/app/(app)/tasks/actions";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { ActionForm, FormFooter, SubmitButton, TextField } from "../ui/form";

/** Round control that finishes a task and asks, in one line, how it went. */
export function TaskCheck({ id, title }: { id: string; title: string }) {
  const t = useTranslations("tasks");
  return (
    <Dialog
      title={t("completeTitle")}
      description={title}
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("completeLabel", { title })} className="group">
          <span className="flex size-6 items-center justify-center rounded-full border-2 border-control text-transparent group-hover:border-accent group-hover:text-accent">
            <Check className="size-4!" strokeWidth={3} aria-hidden />
          </span>
        </Button>
      }
    >
      <ActionForm action={completeTaskAction.bind(null, id)} success={t("completed")}>
        <TextField
          name="outcome"
          label={t("outcome")}
          hint={t("outcomeHint")}
          optional
          maxLength={300}
          autoFocus
        />
        <FormFooter>
          <SubmitButton>{t("completeAction")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}
