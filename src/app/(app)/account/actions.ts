"use server";

import { redirect } from "next/navigation";
import { type FormState } from "@/lib/form-state";
import { act, fields } from "@/server/action";
import { clearSessionCookie } from "@/server/auth/current";
import { changePassword } from "@/server/modules/users";

/** Every session ends, this one included, so the new password is used at once. */
export async function changePasswordAction(_state: FormState, data: FormData): Promise<FormState> {
  const result = await act((ctx) => changePassword(ctx, fields(data)));
  if (result.status !== "ok") return result;
  await clearSessionCookie();
  redirect("/login?reset=1");
}
