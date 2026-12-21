"use server";

import { type FormState } from "@/lib/form-state";
import { act, fields } from "@/server/action";
import { saveSpend } from "@/server/modules/kpis";

export const spendAction = async (_state: FormState, data: FormData) =>
  act((ctx) => saveSpend(ctx, fields(data)));
