"use server";

import { type FormState } from "@/lib/form-state";
import { act } from "@/server/action";
import { approveDraft, rejectDraft } from "@/server/modules/drafts";

export async function approveAction(id: string, _state: FormState, data: FormData): Promise<FormState> {
  const body = data.get("body");
  return act((ctx) => approveDraft(ctx, id, typeof body === "string" ? { body } : {}));
}
export const rejectAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => rejectDraft(ctx, id, data.get("note")));
