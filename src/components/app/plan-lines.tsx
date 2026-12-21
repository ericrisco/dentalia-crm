import { CheckCircle2, Circle, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { lineDoneAction, removeLineAction, removePhaseAction } from "@/app/(app)/plans/actions";
import { type Formatters } from "@/i18n/format";
import { cn } from "@/lib/utils";
import { type LoadedAlternative, type PlanLine } from "@/server/modules/plans";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ActionButton } from "../ui/form";
import { type EditorCatalogue, LineDialog } from "./line-dialog";
import { NameDialog } from "./plan-dialogs";
import { type ToothState } from "./tooth-arch";

export function toothStates(alternative: LoadedAlternative): Record<number, ToothState> {
  const order: ToothState[] = ["declined", "pending", "accepted", "done"];
  const result: Record<number, ToothState> = {};
  for (const line of alternative.phases.flatMap((phase) => phase.lines)) {
    if (line.tooth === null) continue;
    const state = line.doneAt ? "done" : line.decision;
    const current = result[line.tooth];
    // A tooth with several treatments shows the least advanced one that still matters.
    if (!current || order.indexOf(state) < order.indexOf(current) || current === "declined")
      result[line.tooth] = state;
  }
  return result;
}

/** Phases of one alternative. Editable while the version is a draft; afterwards only progress can change. */
export function PlanPhases({
  planId,
  alternative,
  editor,
  canProgress,
  showMoney,
  format,
}: {
  planId: string;
  alternative: LoadedAlternative;
  editor: EditorCatalogue | null;
  canProgress: boolean;
  showMoney: boolean;
  format: Formatters;
}) {
  const t = useTranslations("plans");
  const c = useTranslations("common");
  const phases = alternative.phases.map((phase) => ({ id: phase.id, name: phaseName(phase.name, t) }));
  return (
    <div className="space-y-6">
      {alternative.phases.map((phase) => (
        <section key={phase.id} aria-label={phaseName(phase.name, t)}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <h3 className="font-semibold">{phaseName(phase.name, t)}</h3>
            <div className="flex items-center gap-1">
              {showMoney ? <span className="mr-2 text-muted">{format.money(phase.totalCents)}</span> : null}
              {editor ? (
                <>
                  <NameDialog
                    action="phase"
                    title={t("renamePhase")}
                    label={t("phaseName")}
                    hint={t("phaseHint")}
                    initial={phaseName(phase.name, t)}
                    hidden={{ planId, alternativeId: alternative.id, phaseId: phase.id }}
                    trigger={
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`${t("renamePhase")}: ${phaseName(phase.name, t)}`}
                      >
                        <Pencil aria-hidden />
                      </Button>
                    }
                  />
                  {alternative.phases.length > 1 ? (
                    <ActionButton
                      action={removePhaseAction.bind(null, planId, phase.id)}
                      variant="ghost"
                      size="icon"
                      aria-label={`${t("removePhase")}: ${phaseName(phase.name, t)}`}
                      success={t("removed")}
                    >
                      <Trash2 aria-hidden />
                    </ActionButton>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
          <ul className="divide-y divide-rule">
            {phase.lines.map((line) => (
              <LineRow
                key={line.id}
                line={line}
                {...{ planId, editor, canProgress, showMoney, format, phases }}
              />
            ))}
            {phase.lines.length === 0 ? <li className="py-3 text-muted">{t("phaseEmpty")}</li> : null}
          </ul>
          {editor ? (
            <LineDialog
              planId={planId}
              phaseId={phase.id}
              phases={phases}
              catalogue={editor}
              trigger={
                <Button size="sm" className="mt-2">
                  <Plus aria-hidden /> {t("addLine")}
                </Button>
              }
            />
          ) : null}
        </section>
      ))}
      {editor ? (
        <NameDialog
          action="phase"
          title={t("addPhase")}
          label={t("phaseName")}
          hint={t("phaseHint")}
          hidden={{ planId, alternativeId: alternative.id }}
          trigger={
            <Button variant="ghost" size="sm">
              <Plus aria-hidden /> {t("addPhase")}
            </Button>
          }
        />
      ) : null}
      {showMoney ? (
        <Totals
          alternative={alternative}
          format={format}
          labels={{
            gross: t("gross"),
            discount: t("discounts"),
            insurer: t("insurerPart"),
            total: t("patientTotal"),
            vat: c("none"),
          }}
        />
      ) : null}
    </div>
  );
}

export const phaseName = (name: string, t: (key: "phaseNumber", values: { number: string }) => string) =>
  /^\d+$/.test(name) ? t("phaseNumber", { number: name }) : name;

export function Totals({
  alternative,
  format,
  labels,
}: {
  alternative: LoadedAlternative;
  format: Formatters;
  labels: { gross: string; discount: string; insurer: string; total: string; vat: string };
}) {
  const { grossCents, discountCents, insurerCents, patientCents } = alternative.totals;
  return (
    <dl className="ml-auto max-w-sm space-y-1.5 border-t border-border pt-4">
      {discountCents > 0 || insurerCents > 0 ? (
        <div className="flex justify-between gap-6 text-muted">
          <dt>{labels.gross}</dt>
          <dd>{format.money(grossCents)}</dd>
        </div>
      ) : null}
      {discountCents > 0 ? (
        <div className="flex justify-between gap-6 text-muted">
          <dt>{labels.discount}</dt>
          <dd>−{format.money(discountCents)}</dd>
        </div>
      ) : null}
      {insurerCents > 0 ? (
        <div className="flex justify-between gap-6 text-muted">
          <dt>{labels.insurer}</dt>
          <dd>−{format.money(insurerCents)}</dd>
        </div>
      ) : null}
      <div className="flex items-baseline justify-between gap-6">
        <dt className="font-semibold">{labels.total}</dt>
        <dd className="text-2xl font-semibold">{format.money(patientCents)}</dd>
      </div>
    </dl>
  );
}

export function useAnatomy() {
  const units = useTranslations("enums.unit");
  return (line: PlanLine) =>
    line.tooth !== null
      ? `${line.tooth}${line.surfaces.length ? ` ${line.surfaces.join("")}` : ""}`
      : units(line.unit);
}

function LineRow({
  line,
  planId,
  editor,
  canProgress,
  showMoney,
  format,
  phases,
}: {
  line: PlanLine;
  planId: string;
  editor: EditorCatalogue | null;
  canProgress: boolean;
  showMoney: boolean;
  format: Formatters;
  phases: { id: string; name: string }[];
}) {
  const t = useTranslations("plans");
  const decisions = useTranslations("enums.decision");
  const anatomy = useAnatomy();
  const name = format.procedure(line);
  const label = `${name}, ${anatomy(line)}`;
  const declined = line.decision === "declined";
  return (
    <li className="flex items-center gap-3 py-3">
      {line.decision === "accepted" ? (
        canProgress ? (
          <ActionButton
            action={lineDoneAction.bind(null, planId, line.id, !line.doneAt)}
            variant="ghost"
            size="icon"
            className="-ml-2"
            aria-label={`${line.doneAt ? t("markNotDone") : t("markDone")}: ${label}`}
            success={line.doneAt ? t("reopenedLine") : t("doneLine")}
          >
            {line.doneAt ? (
              <CheckCircle2 className="size-6! text-positive" aria-hidden />
            ) : (
              <Circle className="size-6! text-control" aria-hidden />
            )}
          </ActionButton>
        ) : line.doneAt ? (
          <CheckCircle2 className="size-6 shrink-0 text-positive" aria-hidden />
        ) : (
          <Circle className="size-6 shrink-0 text-control" aria-hidden />
        )
      ) : declined ? (
        <span aria-hidden className={canProgress ? "-ml-2 w-11 shrink-0" : "w-6 shrink-0"} />
      ) : null}
      <span
        className={cn(
          "inline-flex min-h-8 w-20 shrink-0 items-center justify-center rounded-control px-2 py-1 text-center text-sm leading-tight sm:w-28",
          line.tooth !== null ? "bg-accent-soft font-medium" : "bg-raised text-muted",
        )}
      >
        {anatomy(line)}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block", declined && "text-muted line-through")}>{name}</span>
        <span className="block text-sm text-muted">
          {[
            line.code,
            line.quantity > 1 ? `× ${line.quantity}` : null,
            showMoney && line.discountBps ? t("lineDiscount", { percent: line.discountBps / 100 }) : null,
            showMoney && line.insurerCents
              ? t("lineInsurer", { amount: format.money(line.insurerCents) })
              : null,
            line.doneAt ? t("doneOn", { date: format.date(line.doneAt) }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      {declined ? <Badge tone="outline">{decisions("declined")}</Badge> : null}
      {showMoney ? (
        <span className={cn("text-right whitespace-nowrap", declined && "text-muted")}>
          {format.money(line.totalCents)}
        </span>
      ) : null}
      {editor ? (
        <span className="-mr-2 flex">
          <LineDialog
            planId={planId}
            phaseId={line.phaseId}
            phases={phases}
            catalogue={editor}
            line={line}
            trigger={
              <Button variant="ghost" size="icon" aria-label={`${t("editLine")}: ${label}`}>
                <Pencil aria-hidden />
              </Button>
            }
          />
          <ActionButton
            action={removeLineAction.bind(null, planId, line.id)}
            variant="ghost"
            size="icon"
            aria-label={`${t("removeLine")}: ${label}`}
            success={t("removed")}
          >
            <Trash2 aria-hidden />
          </ActionButton>
        </span>
      ) : null}
    </li>
  );
}
