"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { searchPatientsAction } from "@/app/(app)/patients/search-action";
import { cn } from "@/lib/utils";

export interface PatientOption {
  id: string;
  name: string;
  detail: string;
}

/** Accessible combobox over the patient list. `onPick` decides what choosing one means. */
export function PatientCombobox({
  id,
  onPick,
  placeholder,
  label,
  describedBy,
  invalid,
}: {
  id?: string;
  onPick: (patient: PatientOption) => void;
  placeholder: string;
  label?: string;
  describedBy?: string;
  invalid?: boolean;
}) {
  const t = useTranslations("nav");
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<PatientOption[] | null>(null);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const latest = useRef(0);
  const term = q.trim();
  useEffect(() => {
    const turn = ++latest.current;
    if (term.length < 2) return;
    const timer = setTimeout(async () => {
      const found = await searchPatientsAction(term);
      // A slow answer to an old search must not replace a newer one.
      if (latest.current === turn) {
        setOptions(found);
        setActive(found.length > 0 ? 0 : -1);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [term]);
  const shown = term.length >= 2 ? options : null;
  const pick = (option: PatientOption | undefined) => {
    if (!option) return;
    setQ("");
    setOptions(null);
    onPick(option);
  };
  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-muted"
        aria-hidden
      />
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={shown !== null}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        className="control pl-10"
        placeholder={placeholder}
        value={q}
        onChange={(event) => setQ(event.target.value)}
        onBlur={() => setTimeout(() => setOptions(null), 150)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setQ("");
          if (!shown?.length) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setActive((active + (event.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
          }
          if (event.key === "Enter") {
            event.preventDefault();
            pick(shown[active]);
          }
        }}
      />
      {shown ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-40 mt-1 max-h-80 overflow-y-auto rounded-card border border-border bg-surface p-1.5 shadow-lg"
        >
          {shown.length === 0 ? (
            <li className="px-3 py-2.5 text-muted">{t("searchEmpty", { q: term })}</li>
          ) : null}
          {shown.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onPointerDown={(event) => event.preventDefault()}
              onPointerEnter={() => setActive(index)}
              onClick={() => pick(option)}
              className={cn("cursor-pointer rounded-control px-3 py-2", index === active && "bg-active")}
            >
              <span className="block font-medium">{option.name}</span>
              <span className="block text-sm text-muted">{option.detail}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function PatientSearch({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations("nav");
  const router = useRouter();
  return (
    <PatientCombobox
      label={t("searchPatients")}
      placeholder={t("searchPatients")}
      onPick={(patient) => {
        onNavigate?.();
        router.push(`/patients/${patient.id}`);
      }}
    />
  );
}
