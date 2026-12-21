"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { bookAction, rescheduleAction, slotsAction } from "@/app/(app)/agenda/actions";
import { APPOINTMENT_TYPES, type AppointmentType } from "@/lib/domain";
import { daysBetween } from "@/lib/time";
import { Button } from "../ui/button";
import {
  ActionForm,
  FormFooter,
  FormGrid,
  SelectField,
  SubmitButton,
  TextareaField,
  TextField,
} from "../ui/form";
import { Notice } from "../ui/layout";
import { PatientPicker } from "./patient-picker";

interface Props {
  chairs: { id: string; name: string }[];
  professionals: { id: string; name: string; hygieneOnly: boolean }[];
  procedures: { id: string; nameEn: string; nameEs: string; minutes: number; hygienistAllowed: boolean }[];
  today: string;
  firstVisitMaxDays: number;
  initial: {
    day: string;
    time: string;
    chairId: string;
    professionalId: string;
    type: AppointmentType;
    procedureId?: string;
    minutes?: number;
  };
  patient?: { id: string; name: string } | null;
  lead?: { id: string; name: string } | null;
  planId?: string;
  /** Set when moving an existing visit: who and why stay as they are. */
  moving?: { id: string; done: string };
}

const DEFAULT_MINUTES: Record<AppointmentType, number> = {
  first_visit_free: 45,
  first_visit_paid: 45,
  treatment: 45,
  recall: 40,
  emergency: 30,
};

export function BookingForm({
  chairs,
  professionals,
  procedures,
  today,
  firstVisitMaxDays,
  initial,
  patient,
  lead,
  planId,
  moving,
}: Props) {
  const t = useTranslations("agenda");
  const c = useTranslations("common");
  const types = useTranslations("enums.appointmentType");
  const locale = useLocale();
  const [form, setForm] = useState({
    ...initial,
    procedureId: initial.procedureId ?? "",
    minutes: initial.minutes ?? DEFAULT_MINUTES[initial.type],
  });
  const [slots, setSlots] = useState<{ day: string; time: string }[]>([]);
  const set = (change: Partial<typeof form>) => setForm((current) => ({ ...current, ...change }));
  const { chairId, professionalId, day, minutes } = form;
  const from = day && day > today ? day : today;
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const found = await slotsAction({ chairId, professionalId, from, minutes });
      if (current) setSlots(found);
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [chairId, professionalId, from, minutes]);
  const who = professionals.find((user) => user.id === professionalId);
  const allowed = procedures.filter((row) => !who?.hygieneOnly || row.hygienistAllowed);
  const isFirstVisit = form.type.startsWith("first_visit");
  const wait = isFirstVisit && day ? daysBetween(today, day) : 0;
  const slotDate = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(new Date(`${value}T00:00:00Z`));
  return (
    <ActionForm action={moving ? rescheduleAction.bind(null, moving.id) : bookAction} success={moving?.done}>
      {moving ? null : (
        <>
          {lead ? (
            <>
              <input type="hidden" name="leadId" value={lead.id} />
              <p className="rounded-card bg-raised px-4 py-3">
                <span className="text-muted">{t("for")}</span>{" "}
                <span className="font-medium">{lead.name}</span>
              </p>
            </>
          ) : (
            <PatientPicker name="patientId" label={t("patient")} initial={patient} />
          )}
          {planId ? <input type="hidden" name="planId" value={planId} /> : null}
          <FormGrid>
            <SelectField
              name="type"
              label={t("type")}
              value={form.type}
              onChange={(event) =>
                set({
                  type: event.target.value as AppointmentType,
                  ...(form.procedureId
                    ? {}
                    : { minutes: DEFAULT_MINUTES[event.target.value as AppointmentType] }),
                })
              }
              options={APPOINTMENT_TYPES.map((value) => ({ value, label: types(value) }))}
            />
            <SelectField
              name="procedureId"
              label={t("procedure")}
              optional
              placeholder={t("noProcedure")}
              value={form.procedureId}
              onChange={(event) => {
                const next = procedures.find((row) => row.id === event.target.value);
                set({ procedureId: event.target.value, ...(next ? { minutes: next.minutes } : {}) });
              }}
              options={allowed.map((row) => ({
                value: row.id,
                label: locale === "en" ? row.nameEn : row.nameEs,
              }))}
            />
          </FormGrid>
        </>
      )}
      <FormGrid>
        <SelectField
          name="professionalId"
          label={t("professional")}
          value={professionalId}
          onChange={(event) => set({ professionalId: event.target.value })}
          hint={who?.hygieneOnly ? t("hygieneOnly") : undefined}
          options={professionals.map((user) => ({ value: user.id, label: user.name }))}
        />
        <SelectField
          name="chairId"
          label={t("chair")}
          value={chairId}
          onChange={(event) => set({ chairId: event.target.value })}
          options={chairs.map((chair) => ({ value: chair.id, label: chair.name }))}
        />
        <TextField
          name="day"
          type="date"
          min={today}
          label={c("date")}
          value={day}
          onChange={(event) => set({ day: event.target.value })}
        />
        <div className="grid grid-cols-2 gap-4">
          <TextField
            name="time"
            type="time"
            step={300}
            label={t("time")}
            value={form.time}
            onChange={(event) => set({ time: event.target.value })}
          />
          <TextField
            name="durationMinutes"
            type="number"
            min={5}
            max={480}
            step={5}
            label={t("minutes")}
            value={minutes}
            onChange={(event) => set({ minutes: Number(event.target.value) })}
          />
        </div>
      </FormGrid>
      {wait > firstVisitMaxDays ? (
        <Notice role="status">{t("lateFirstVisit", { days: wait, max: firstVisitMaxDays })}</Notice>
      ) : null}
      {slots.length > 0 ? (
        <div role="group" aria-labelledby="next-free">
          <p id="next-free" className="mb-1.5 text-sm text-muted">
            {t("nextFree")}
          </p>
          <div className="flex flex-wrap gap-2">
            {slots.map((slot) => (
              <Button
                key={slot.day + slot.time}
                size="sm"
                aria-pressed={slot.day === day && slot.time === form.time}
                className="aria-pressed:border-primary aria-pressed:bg-accent-soft"
                onClick={() => set(slot)}
              >
                {slot.day === day ? "" : `${slotDate(slot.day)}, `}
                {slot.time}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {moving ? null : (
        <TextareaField name="note" label={c("note")} hint={t("noteHint")} optional rows={2} maxLength={300} />
      )}
      <FormFooter>
        <SubmitButton>{moving ? t("moveAction") : t("bookAction")}</SubmitButton>
      </FormFooter>
    </ActionForm>
  );
}
