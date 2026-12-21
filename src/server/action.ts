import "server-only";
import { revalidatePath } from "next/cache";
import { notFound, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { type FormState } from "@/lib/form-state";
import { requireCtx } from "./auth/current";
import { type Ctx } from "./context";
import { AppError } from "./errors";

/** Turns a failure into something a form can show. Unexpected errors are logged without personal data. */
export function toFormState(error: unknown): FormState {
  unstable_rethrow(error);
  if (error instanceof AppError) {
    return {
      status: "error",
      code: error.code,
      params: error.params,
      fields: error.field ? { [error.field]: error.code } : undefined,
    };
  }
  if (error instanceof z.ZodError) {
    const fields = Object.fromEntries(
      error.issues.toReversed().map((issue) => [issue.path.join("."), issue.message]),
    );
    return { status: "error", code: "invalid", fields };
  }
  console.error(
    "Unexpected error in an action:",
    error instanceof Error ? (error.stack ?? error.name) : "unknown",
  );
  return { status: "error", code: "unexpected" };
}

/** Runs a service for the signed-in person and refreshes what is on screen. */
export async function act(run: (ctx: Ctx) => Promise<unknown>): Promise<FormState> {
  const ctx = await requireCtx();
  try {
    const data = await run(ctx);
    revalidatePath("/", "layout");
    return { status: "ok", data };
  } catch (error) {
    return toFormState(error);
  }
}

/**
 * Form fields as a plain object. Repeated names and names ending in `[]` become arrays. Services validate every
 * value, so the cast only spares each action a second schema.
 */
export function fields<T>(data: FormData): T {
  const result: Record<string, unknown> = {};
  for (const name of new Set(data.keys())) {
    if (name.startsWith("$ACTION")) continue;
    const values = data.getAll(name).filter((value) => typeof value === "string");
    result[name.replace(/\[\]$/, "")] = name.endsWith("[]") || values.length > 1 ? values : values[0];
  }
  return result as T;
}

/** For pages: a record that does not exist, or that this person may not know about, is a 404. */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  }
}
