"use server";

import { redirect } from "next/navigation";
import { type FormState } from "@/lib/form-state";
import { isDay } from "@/lib/time";
import { act, fields } from "@/server/action";
import { requireCtx } from "@/server/auth/current";
import { AppError } from "@/server/errors";
import * as agenda from "@/server/modules/agenda";

export async function bookAction(_state: FormState, data: FormData): Promise<FormState> {
  const result = await act((ctx) => agenda.bookAppointment(ctx, fields(data)));
  if (result.status === "ok") redirect(`/agenda?date=${String(data.get("day"))}`);
  return result;
}

export async function rescheduleAction(id: string, _state: FormState, data: FormData): Promise<FormState> {
  return act((ctx) => agenda.rescheduleAppointment(ctx, id, fields(data)));
}

export const visitStatusAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => agenda.setAppointmentStatus(ctx, id, data.get("status"), data.get("reason") ?? undefined));

/** A cancel from the visit page reloads it with the offer to leave a call, shown only right after the cancel. */
export async function cancelVisitAction(id: string, state: FormState, data: FormData): Promise<FormState> {
  const result = await visitStatusAction(id, state, data);
  if (result.status === "ok") redirect(`/agenda/${id}?cancelled=1`);
  return result;
}

export const rebookCallAction = async (id: string, dayPart: string) =>
  act(async (ctx) => ({ dueOn: (await agenda.leaveRebookCall(ctx, id, dayPart)).task.dueOn }));

/** Next free slots for the booking form. */
export async function slotsAction(input: {
  chairId: string;
  professionalId: string;
  from: string;
  minutes: number;
}) {
  const ctx = await requireCtx();
  if (
    !input.chairId ||
    !input.professionalId ||
    !isDay(input.from) ||
    !(input.minutes >= 5 && input.minutes <= 480)
  )
    return [];
  try {
    return await agenda.findSlots(ctx, {
      chairId: input.chairId,
      professionalId: input.professionalId,
      from: input.from,
      minutes: Math.round(input.minutes),
    });
  } catch (error) {
    if (error instanceof AppError) return [];
    throw error;
  }
}
