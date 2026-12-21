"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "../ui/button";
import { useFormState } from "../ui/form";
import { PatientCombobox } from "./patient-search";

/** Form field that holds one patient. Submits the id under `name`. */
export function PatientPicker({
  name,
  label,
  initial,
  optional,
  hint,
}: {
  name: string;
  label: string;
  initial?: { id: string; name: string } | null;
  optional?: boolean;
  hint?: string;
}) {
  const t = useTranslations("common");
  const n = useTranslations("nav");
  const v = useTranslations("validation");
  const id = useId();
  const { state } = useFormState();
  const [value, setValue] = useState(initial ?? null);
  const code = state.status === "error" ? state.fields?.[name] : undefined;
  const error = code && !value ? (v.has(code as never) ? v(code as never) : v("invalid")) : null;
  return (
    <div className="min-w-0">
      <label htmlFor={value ? undefined : id} className="mb-1.5 block font-medium">
        {label}
        {optional ? <span className="ml-1.5 text-sm font-normal text-muted">{t("optional")}</span> : null}
      </label>
      <input type="hidden" name={name} value={value?.id ?? ""} />
      {value ? (
        <div className="flex h-11 items-center justify-between gap-2 rounded-control border border-control bg-raised pl-3">
          <span className="truncate">{value.name}</span>
          <Button
            variant="ghost"
            size="icon"
            className="size-10"
            onClick={() => setValue(null)}
            aria-label={`${t("remove")}: ${value.name}`}
          >
            <X aria-hidden />
          </Button>
        </div>
      ) : (
        <PatientCombobox
          id={id}
          placeholder={n("searchHint")}
          onPick={setValue}
          invalid={Boolean(error)}
          describedBy={error ? `${id}-error` : undefined}
        />
      )}
      {hint ? <p className="mt-1 text-sm text-muted">{hint}</p> : null}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm font-medium text-negative">
          {error}
        </p>
      ) : null}
    </div>
  );
}
