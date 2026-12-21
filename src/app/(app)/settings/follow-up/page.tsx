import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActionButton, ActionForm, CheckboxField, SubmitButton } from "@/components/ui/form";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { requirePage } from "@/server/auth/current";
import { listCadences } from "@/server/modules/cadences";
import { removeStepAction, saveCadenceAction } from "../actions";
import { StepDialog } from "../dialogs";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings"))("nav.followUp") };
}

export default async function FollowUpPage() {
  const ctx = await requirePage("settings:manage");
  const [t, c, enums, cadences] = await Promise.all([
    getTranslations("settings"),
    getTranslations("common"),
    getTranslations("enums"),
    listCadences(ctx),
  ]);
  return (
    <div className="max-w-3xl">
      <PageHeader title={t("nav.followUp")} subtitle={t("followUpHint")} />
      {cadences.length === 0 ? (
        <EmptyState title={t("followUpNone")}>{t("followUpNoneBody")}</EmptyState>
      ) : null}
      <div className="space-y-5">
        {cadences.map((cadence) => (
          <Panel
            key={cadence.id}
            title={enums(`cadenceTrigger.${cadence.trigger}`)}
            description={t(`cadenceHints.${cadence.trigger}`)}
            actions={<StepDialog templateId={cadence.id} />}
          >
            <ol className="mb-3 divide-y divide-rule">
              {cadence.steps.map((step) => (
                <li key={step.id} className="flex items-center gap-4 py-2">
                  <span className="w-20 shrink-0 font-medium">
                    {t("dayNumber", { day: step.offsetDays })}
                  </span>
                  <span className="min-w-0 flex-1">
                    {step.title}
                    <span className="block text-sm text-muted">
                      {enums(`channel.${step.channel}`)} · {enums(`role.${step.assigneeRole}`)}
                    </span>
                  </span>
                  <ActionButton
                    action={removeStepAction.bind(null, step.id)}
                    size="sm"
                    variant="ghost"
                    success={t("stepRemoved")}
                    aria-label={`${c("remove")}: ${step.title}`}
                  >
                    {c("remove")}
                  </ActionButton>
                </li>
              ))}
              {cadence.steps.length === 0 ? <li className="py-2 text-muted">{t("noSteps")}</li> : null}
            </ol>
            <ActionForm
              action={saveCadenceAction.bind(null, cadence.id)}
              success={c("saved")}
              className="space-y-0 border-t border-rule pt-2"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2">
                <CheckboxField name="isActive" label={t("cadenceActive")} defaultChecked={cadence.isActive} />
                <CheckboxField
                  name="skipWeekends"
                  label={t("skipWeekends")}
                  hint={t("skipWeekendsHint")}
                  defaultChecked={cadence.skipWeekends}
                />
              </div>
              <SubmitButton variant="secondary" size="sm">
                {c("save")}
              </SubmitButton>
            </ActionForm>
          </Panel>
        ))}
      </div>
    </div>
  );
}
