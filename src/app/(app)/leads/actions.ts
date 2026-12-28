"use server";

import { redirect } from "next/navigation";
import { type FormState } from "@/lib/form-state";
import { act, fields } from "@/server/action";
import { AppError } from "@/server/errors";
import { importLeads } from "@/server/modules/intake";
import * as leads from "@/server/modules/leads";
import { addNote } from "@/server/modules/timeline";

export async function createLeadAction(_state: FormState, data: FormData): Promise<FormState> {
  const result = await act(async (ctx) => (await leads.createLead(ctx, fields(data))).id);
  if (result.status === "ok") redirect(`/leads/${String(result.data)}`);
  return result;
}

export async function updateLeadAction(id: string, _state: FormState, data: FormData): Promise<FormState> {
  const result = await act((ctx) => leads.updateLead(ctx, id, fields(data)));
  // A redirect rejects the action in the browser, so the lead page says it was saved.
  if (result.status === "ok") redirect(`/leads/${id}?updated=1`);
  return result;
}

export const logContactAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => leads.logContact(ctx, id, fields(data)));
export const assignLeadAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => leads.assignLead(ctx, id, data.get("ownerId")));
export const moveLeadAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => leads.moveLead(ctx, id, fields(data)));
export const leadNoteAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => addNote(ctx, { leadId: id }, { kind: "commercial", body: String(data.get("body") ?? "") }));

export async function convertLeadAction(id: string, _state: FormState, data: FormData): Promise<FormState> {
  const input = fields<{ patientId?: string; firstName?: string; lastName?: string }>(data);
  const result = await act(async (ctx) => (await leads.convertLead(ctx, id, input)).id);
  if (result.status === "ok") redirect(`/patients/${String(result.data)}`);
  return result;
}

export async function importLeadsAction(_state: FormState, data: FormData): Promise<FormState> {
  return act(async (ctx) => {
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) throw new AppError("file_required", {}, "file");
    if (file.size > 1_000_000) throw new AppError("csv_too_large", { max: 1000 }, "file");
    return importLeads(ctx, new Uint8Array(await file.arrayBuffer()));
  });
}
