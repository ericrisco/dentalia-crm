"use server";

import { type FormState } from "@/lib/form-state";
import { act, fields } from "@/server/action";
import * as tasks from "@/server/modules/tasks";

export const createTaskAction = async (_state: FormState, data: FormData) =>
  act((ctx) => tasks.createTask(ctx, fields(data)));
export const completeTaskAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => tasks.completeTask(ctx, id, data.get("outcome")));
export const postponeTaskAction = async (id: string, _state: FormState, data: FormData) =>
  act((ctx) => tasks.postponeTask(ctx, id, data.get("dueOn")));
