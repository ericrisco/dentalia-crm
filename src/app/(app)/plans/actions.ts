"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type FormState } from "@/lib/form-state";
import { act, fields } from "@/server/action";
import * as plans from "@/server/modules/plans";

export async function createPlanAction(_state: FormState, data: FormData): Promise<FormState> {
  const result = await act(async (ctx) => (await plans.createPlan(ctx, fields(data))).id);
  if (result.status === "ok") redirect(`/plans/${String(result.data)}`);
  return result;
}

export const updatePlanAction = async (id: string, _s: FormState, data: FormData) =>
  act((ctx) => plans.updatePlanDetails(ctx, id, fields(data)));
export const addAlternativeAction = async (id: string, _s: FormState, data: FormData) =>
  act((ctx) => plans.addAlternative(ctx, id, String(data.get("title") ?? "")));
export const activateAlternativeAction = async (
  id: string,
  alternativeId: string,
  _s: FormState,
  _d: FormData,
) => act((ctx) => plans.activateAlternative(ctx, id, alternativeId));
export const removeAlternativeAction = async (
  id: string,
  alternativeId: string,
  _s: FormState,
  _d: FormData,
) => act((ctx) => plans.removeAlternative(ctx, id, alternativeId));
export const savePhaseAction = async (id: string, _s: FormState, data: FormData) =>
  act((ctx) => plans.savePhase(ctx, id, fields(data)));
export const removePhaseAction = async (id: string, phaseId: string, _s: FormState, _d: FormData) =>
  act((ctx) => plans.removePhase(ctx, id, phaseId));
export const saveLineAction = async (id: string, lineId: string | null, _s: FormState, data: FormData) =>
  act((ctx) => plans.saveLine(ctx, id, lineId, fields(data)));
export const removeLineAction = async (id: string, lineId: string, _s: FormState, _d: FormData) =>
  act((ctx) => plans.removeLine(ctx, id, lineId));
export const lineDoneAction = async (
  id: string,
  lineId: string,
  done: boolean,
  _s: FormState,
  _d: FormData,
) => act((ctx) => plans.setLineDone(ctx, id, lineId, done));
export const presentAction = async (id: string, _s: FormState, data: FormData) =>
  act((ctx) => plans.presentPlan(ctx, id, { decisionMakerPresent: false, ...fields<object>(data) }));
export const acceptAction = async (id: string, _s: FormState, data: FormData) =>
  act((ctx) => plans.acceptPlan(ctx, id, fields(data)));
export const movePlanAction = async (id: string, _s: FormState, data: FormData) =>
  act((ctx) => plans.movePlan(ctx, id, fields(data)));
export const followupAction = async (id: string, _s: FormState, data: FormData) =>
  act((ctx) => plans.setFollowup(ctx, id, data.get("nextFollowupOn")));
export const paymentAction = async (id: string, _s: FormState, data: FormData) =>
  act((ctx) => plans.recordPayment(ctx, id, fields(data)));
export async function cancelPaymentAction(
  paymentId: string,
  _s: FormState,
  data: FormData,
): Promise<FormState> {
  const result = await act((ctx) => plans.cancelPayment(ctx, paymentId, fields(data)));
  // Somebody else cancelled it first: show the row as it is now.
  if (result.status === "error" && result.code === "payment_cancelled") revalidatePath("/", "layout");
  return result;
}
export const financingAction = async (id: string, _s: FormState, data: FormData) =>
  act((ctx) =>
    plans.addFinancing(ctx, id, {
      linkedCredit: false,
      ...fields<{ lender: string; amount: string; termMonths: string }>(data),
    }),
  );
export const financingStatusAction = async (id: string, financingId: string, _s: FormState, data: FormData) =>
  act((ctx) => plans.setFinancingStatus(ctx, id, financingId, data.get("status")));
export const perPhaseAction = async (id: string, _s: FormState, _d: FormData) =>
  act((ctx) => plans.schedulePerPhase(ctx, id));

export async function newVersionAction(id: string, _s: FormState, _d: FormData): Promise<FormState> {
  const result = await act((ctx) => plans.createNewVersion(ctx, id));
  if (result.status === "ok") redirect(`/plans/${id}`);
  return result;
}

export async function scheduleAction(id: string, _s: FormState, data: FormData): Promise<FormState> {
  const labels = data.getAll("label").map(String);
  const amounts = data.getAll("amount").map(String);
  const dates = data.getAll("dueOn").map(String);
  const items = labels
    .map((label, index) => ({ label, amount: amounts[index] ?? "", dueOn: dates[index] ?? "" }))
    .filter((item) => item.label || item.amount);
  const result = await act((ctx) => plans.saveSchedule(ctx, id, { items }));
  return result.status === "error" && result.fields
    ? { status: "error", code: "schedule_incomplete" }
    : result;
}
