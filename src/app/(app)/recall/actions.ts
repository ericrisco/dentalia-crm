"use server";

import { type FormState } from "@/lib/form-state";
import { act } from "@/server/action";
import { logRecallContact } from "@/server/modules/recall";

export const recallContactAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => logRecallContact(ctx, id, data.get("channel")));
