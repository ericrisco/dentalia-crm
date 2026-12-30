import Link from "next/link";
import { useTranslations } from "next-intl";
import { type Formatters } from "@/i18n/format";
import { fullName, planRef } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type TaskRow } from "@/server/modules/tasks";
import { TaskCheck } from "./task-check";
import { PostponeTask } from "./task-dialog";

/** Tasks as a queue to work through: who to contact, how, and when it was due. */
export function TaskList({
  rows,
  format,
  today,
  canWrite,
  money,
}: {
  rows: TaskRow[];
  format: Formatters;
  today: string;
  canWrite: boolean;
  money: boolean;
}) {
  const t = useTranslations("tasks");
  const channels = useTranslations("enums.channel");
  const roles = useTranslations("enums.role");
  const dayParts = useTranslations("enums.dayPart");
  return (
    <ul className="divide-y divide-rule">
      {rows.map(({ task, assignee, patient, lead, plan, preferredDayPart }) => {
        const who = patient
          ? { href: `/patients/${task.patientId}`, name: fullName(patient), phone: patient.phone }
          : lead
            ? { href: `/leads/${task.leadId}`, name: lead.name, phone: lead.phone }
            : null;
        const open = task.status === "open";
        return (
          <li key={task.id} className="flex items-start gap-2 px-3 py-3">
            {open && canWrite ? (
              <TaskCheck id={task.id} title={task.title} />
            ) : (
              <span className="size-2 shrink-0" />
            )}
            <div className="grid grid-cols-1 min-w-0 flex-1 gap-x-6 gap-y-1 pt-1.5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_170px]">
              <div className="min-w-0">
                <p className="font-medium">{task.title}</p>
                <p className="text-sm text-muted">
                  {[
                    task.channel ? channels(task.channel) : null,
                    task.cadenceTrigger ? t("fromCadence") : null,
                    preferredDayPart ? dayParts(preferredDayPart) : null,
                    task.detail,
                    task.outcome,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <div className="min-w-0">
                {who ? (
                  <>
                    <Link href={who.href} className="font-medium underline-offset-4 hover:underline">
                      {who.name}
                    </Link>
                    {who.phone ? (
                      <span className="ml-2 whitespace-nowrap text-muted">{who.phone}</span>
                    ) : null}
                  </>
                ) : (
                  <span className="text-muted">–</span>
                )}
                {plan && task.planId ? (
                  <p className="truncate text-sm text-muted">
                    <Link href={`/plans/${task.planId}`} className="underline-offset-4 hover:underline">
                      {planRef(plan.number)} · {plan.title}
                    </Link>
                    {money ? ` · ${format.money(plan.totalCents)}` : ""}
                  </p>
                ) : null}
              </div>
              <div className="md:text-right">
                <p className={cn(open && task.dueOn < today && "font-medium text-negative")}>
                  {open
                    ? format.relativeDay(task.dueOn)
                    : t("doneOn", { date: format.date(task.completedAt) })}
                </p>
                <p className="text-sm text-muted">
                  {assignee ?? (task.assigneeRole ? roles(task.assigneeRole) : "")}
                </p>
              </div>
            </div>
            {open && canWrite ? <PostponeTask id={task.id} title={task.title} dueOn={task.dueOn} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
