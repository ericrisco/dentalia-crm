"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { saveLineAction } from "@/app/(app)/plans/actions";
import { SPECIALTIES, type Specialty, type Unit } from "@/lib/domain";
import {
  isFdiTooth,
  PERMANENT_LOWER,
  PERMANENT_UPPER,
  PRIMARY_LOWER,
  PRIMARY_UPPER,
  type Surface,
  surfacesOf,
} from "@/lib/fdi";
import { amountInput, formatMoney, lineTotals, parseAmount } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Dialog } from "../ui/dialog";
import {
  ActionForm,
  FormFooter,
  FormGrid,
  SelectField,
  SubmitButton,
  TextField,
  useFormState,
} from "../ui/form";

export interface EditorCatalogue {
  procedures: {
    id: string;
    code: string;
    nameEn: string;
    nameEs: string;
    specialty: Specialty;
    unit: Unit;
  }[];
  lists: { id: string; name: string }[];
  prices: Record<string, Record<string, number>>;
  currency: string;
}
export interface EditableLine {
  id: string;
  phaseId: string;
  procedureId: string;
  priceListId: string | null;
  tooth: number | null;
  surfaces: string[];
  quantity: number;
  unitPriceCents: number;
  discountBps: number;
  insurerCents: number;
}

export function LineDialog({
  planId,
  phaseId,
  phases,
  catalogue,
  line,
  trigger,
}: {
  planId: string;
  phaseId: string;
  phases: { id: string; name: string }[];
  catalogue: EditorCatalogue;
  line?: EditableLine;
  trigger: ReactNode;
}) {
  const t = useTranslations("plans");
  return (
    <Dialog wide title={line ? t("editLine") : t("addLine")} trigger={trigger}>
      <LineForm planId={planId} phaseId={phaseId} phases={phases} catalogue={catalogue} line={line} />
    </Dialog>
  );
}

function LineForm({
  planId,
  phaseId,
  phases,
  catalogue,
  line,
}: Omit<Parameters<typeof LineDialog>[0], "trigger">) {
  const t = useTranslations("plans");
  const c = useTranslations("common");
  const units = useTranslations("enums.unit");
  const specialties = useTranslations("enums.specialty");
  const locale = useLocale();
  const [procedureId, setProcedure] = useState(line?.procedureId ?? "");
  const [listId, setList] = useState(line?.priceListId ?? catalogue.lists[0]?.id ?? "");
  const [price, setPrice] = useState(line ? amountInput(line.unitPriceCents, locale) : "");
  const [quantity, setQuantity] = useState(String(line?.quantity ?? 1));
  const [discount, setDiscount] = useState(line?.discountBps ? String(line.discountBps / 100) : "");
  const [insurer, setInsurer] = useState(line?.insurerCents ? amountInput(line.insurerCents, locale) : "");
  const procedure = catalogue.procedures.find((row) => row.id === procedureId);
  const listPrice = catalogue.prices[listId]?.[procedureId];
  const name = (row: { nameEn: string; nameEs: string }) => (locale === "en" ? row.nameEn : row.nameEs);
  const choose = (nextProcedure: string, nextList: string) => {
    setProcedure(nextProcedure);
    setList(nextList);
    const next = catalogue.prices[nextList]?.[nextProcedure];
    setPrice(next === undefined ? "" : amountInput(next, locale));
  };
  const unitPriceCents = parseAmount(price);
  const totals =
    unitPriceCents === null
      ? null
      : lineTotals({
          unitPriceCents,
          quantity: Math.max(1, Number(quantity) || 1),
          discountBps: Math.min(10_000, Math.round(Number(discount.replace(",", ".")) * 100) || 0),
          insurerCents: parseAmount(insurer || "0") ?? 0,
        });
  return (
    <ActionForm
      action={saveLineAction.bind(null, planId, line?.id ?? null)}
      success={line ? c("saved") : t("lineAdded")}
    >
      {phases.length > 1 ? (
        <SelectField
          name="phaseId"
          label={t("phase")}
          defaultValue={line?.phaseId ?? phaseId}
          options={phases.map((phase) => ({ value: phase.id, label: phase.name }))}
        />
      ) : (
        <input type="hidden" name="phaseId" value={phaseId} />
      )}
      <ProcedureSelect value={procedureId} onChange={(id) => choose(id, listId)}>
        {SPECIALTIES.map((specialty) => {
          const rows = catalogue.procedures.filter((row) => row.specialty === specialty);
          return rows.length ? (
            <optgroup key={specialty} label={specialties(specialty)}>
              {rows.map((row) => (
                <option key={row.id} value={row.id}>
                  {name(row)} · {units(row.unit)}
                </option>
              ))}
            </optgroup>
          ) : null;
        })}
      </ProcedureSelect>
      {procedure && (procedure.unit === "tooth" || procedure.unit === "surface") ? (
        <ToothFields
          withSurfaces={procedure.unit === "surface"}
          tooth={line?.tooth ?? null}
          surfaces={line?.surfaces ?? []}
        />
      ) : null}
      <FormGrid>
        <SelectField
          name="priceListId"
          label={t("priceList")}
          value={listId}
          onChange={(event) => choose(procedureId, event.target.value)}
          options={catalogue.lists.map((row) => ({ value: row.id, label: row.name }))}
        />
        <TextField
          name="unitPrice"
          label={t("unitPrice")}
          inputMode="decimal"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
          hint={
            listPrice === undefined
              ? procedure
                ? t("noListPrice")
                : undefined
              : t("listPrice", { price: formatMoney(listPrice, locale, catalogue.currency) })
          }
        />
        <TextField
          name="quantity"
          type="number"
          min={1}
          max={99}
          label={t("quantity")}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
        />
        <TextField
          name="discount"
          label={t("discount")}
          inputMode="decimal"
          optional
          value={discount}
          onChange={(event) => setDiscount(event.target.value)}
          placeholder="0"
        />
        <TextField
          name="insurerPays"
          label={t("insurerPays")}
          inputMode="decimal"
          optional
          value={insurer}
          onChange={(event) => setInsurer(event.target.value)}
          placeholder="0,00"
        />
        <div className="self-end pb-2.5 sm:text-right" aria-live="polite">
          <span className="text-muted">{t("patientPays")}</span>{" "}
          <span className="ml-1 text-xl font-semibold">
            {totals ? formatMoney(totals.patient, locale, catalogue.currency) : "–"}
          </span>
        </div>
      </FormGrid>
      <FormFooter>
        <SubmitButton>{line ? c("save") : t("addLine")}</SubmitButton>
      </FormFooter>
    </ActionForm>
  );
}

function ProcedureSelect({
  value,
  onChange,
  children,
}: {
  value: string;
  onChange: (id: string) => void;
  children: ReactNode;
}) {
  const t = useTranslations("plans");
  const v = useTranslations("validation");
  const { state } = useFormState();
  const invalid = state.status === "error" && Boolean(state.fields?.procedureId) && !value;
  return (
    <label className="block">
      <span className="mb-1.5 block font-medium">{t("treatment")}</span>
      <select
        name="procedureId"
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={invalid || undefined}
        className="control"
      >
        <option value="">{t("chooseTreatment")}</option>
        {children}
      </select>
      {invalid ? <span className="mt-1 block text-sm font-medium text-negative">{v("required")}</span> : null}
    </label>
  );
}

/** Tooth picker drawn as the two arches. Each tooth is a radio button, so arrow keys and screen readers work. */
function ToothFields({
  withSurfaces,
  tooth: initialTooth,
  surfaces: initialSurfaces,
}: {
  withSurfaces: boolean;
  tooth: number | null;
  surfaces: string[];
}) {
  const t = useTranslations("plans");
  const e = useTranslations("errors");
  const names = useTranslations("enums.surface");
  const { state } = useFormState();
  const [tooth, setTooth] = useState(initialTooth);
  const [primary, setPrimary] = useState(initialTooth !== null && initialTooth > 50);
  const [surfaces, setSurfaces] = useState(initialSurfaces);
  const code = state.status === "error" ? state.fields?.tooth : undefined;
  const rows = primary ? [PRIMARY_UPPER, PRIMARY_LOWER] : [PERMANENT_UPPER, PERMANENT_LOWER];
  const available: Surface[] = tooth !== null && isFdiTooth(tooth) ? surfacesOf(tooth) : [];
  return (
    <div className="space-y-4 rounded-card bg-raised p-4">
      <fieldset aria-invalid={code ? true : undefined}>
        <legend className="float-left font-medium">{t("tooth")}</legend>
        <button
          type="button"
          className="float-right min-h-8 text-sm text-accent underline underline-offset-4"
          onClick={() => setPrimary(!primary)}
        >
          {primary ? t("permanentTeeth") : t("primaryTeeth")}
        </button>
        <div className="clear-both overflow-x-auto pt-2">
          <div className="mx-auto w-fit space-y-1.5">
            {rows.map((teeth, row) => (
              <div key={row} className="flex gap-1">
                {teeth.map((number, index) => (
                  <label
                    key={number}
                    className={cn(
                      "relative flex h-11 w-9 cursor-pointer items-center justify-center rounded-control border text-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                      index === teeth.length / 2 && "ml-2.5",
                      tooth === number
                        ? "border-primary bg-primary font-semibold text-white"
                        : "border-control bg-surface hover:bg-active",
                    )}
                  >
                    <input
                      type="radio"
                      name="tooth"
                      value={number}
                      checked={tooth === number}
                      onChange={() => {
                        setTooth(number);
                        setSurfaces(
                          surfaces.filter((surface) => (surfacesOf(number) as string[]).includes(surface)),
                        );
                      }}
                      className="absolute inset-0 cursor-pointer opacity-0"
                    />
                    {number}
                  </label>
                ))}
              </div>
            ))}
          </div>
        </div>
      </fieldset>
      {withSurfaces ? (
        <fieldset disabled={tooth === null}>
          <legend className="mb-1.5 font-medium">{t("surfaces")}</legend>
          {tooth === null ? <p className="text-muted">{t("chooseToothFirst")}</p> : null}
          <div className="flex flex-wrap gap-2">
            {available.map((surface) => {
              const checked = surfaces.includes(surface);
              return (
                <label
                  key={surface}
                  className={cn(
                    "relative flex h-11 cursor-pointer items-center rounded-control border px-3.5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                    checked
                      ? "border-primary bg-primary text-white"
                      : "border-control bg-surface hover:bg-active",
                  )}
                >
                  <input
                    type="checkbox"
                    name="surfaces[]"
                    value={surface}
                    checked={checked}
                    onChange={() =>
                      setSurfaces(checked ? surfaces.filter((s) => s !== surface) : [...surfaces, surface])
                    }
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  {names(surface)}
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      {code ? <p className="text-sm font-medium text-negative">{e(code as "tooth_required")}</p> : null}
    </div>
  );
}
