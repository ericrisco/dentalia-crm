"use server";

import { redirect } from "next/navigation";
import { type FormState } from "@/lib/form-state";
import { act, fields } from "@/server/action";
import * as patients from "@/server/modules/patients";
import * as recall from "@/server/modules/recall";
import { addNote } from "@/server/modules/timeline";

export async function createPatientAction(_state: FormState, data: FormData): Promise<FormState> {
  const result = await act(async (ctx) => (await patients.createPatient(ctx, fields(data))).id);
  if (result.status === "ok") redirect(`/patients/${String(result.data)}`);
  return result;
}

export async function updatePatientAction(id: string, _state: FormState, data: FormData): Promise<FormState> {
  const result = await act((ctx) => patients.updatePatient(ctx, id, fields(data)));
  if (result.status === "ok") redirect(`/patients/${id}`);
  return result;
}

export const patientStatusAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => patients.setPatientStatus(ctx, id, data.get("status")));
export const consentAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => patients.recordConsent(ctx, id, fields(data)));
export const noteAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => addNote(ctx, { patientId: id }, fields(data)));
export const recallAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => recall.saveRecall(ctx, id, fields(data)));
