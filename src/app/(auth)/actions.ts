"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { isLocale } from "@/i18n/messages";
import { LOCALE_COOKIE } from "@/i18n/request";
import { type FormState } from "@/lib/form-state";
import { fields, toFormState } from "@/server/action";
import {
  clearSessionCookie,
  currentRequest,
  currentSession,
  requireCtx,
  sessionToken,
  setSessionCookie,
} from "@/server/auth/current";
import * as auth from "@/server/auth/service";
import { database } from "@/server/db";
import { env } from "@/server/env";
import { setLocale } from "@/server/modules/users";

export async function loginAction(_state: FormState, data: FormData): Promise<FormState> {
  try {
    const session = await auth.login(database(), fields(data), await currentRequest());
    await setSessionCookie(session.token, session.expiresAt);
  } catch (error) {
    return toFormState(error);
  }
  redirect("/");
}

export async function logoutAction() {
  const token = await sessionToken();
  if (token) await auth.logout(database(), token, await currentRequest());
  await clearSessionCookie();
  redirect("/login");
}

export async function forgotAction(_state: FormState, data: FormData): Promise<FormState> {
  try {
    const send = await auth.requestPasswordReset(
      database(),
      fields(data),
      await currentRequest(),
      env().APP_URL,
    );
    if (send)
      after(() =>
        send().catch((error: unknown) =>
          console.error("Password email not sent:", error instanceof Error ? error.name : "unknown"),
        ),
      );
    return { status: "ok" };
  } catch (error) {
    return toFormState(error);
  }
}

export async function resetAction(token: string, _state: FormState, data: FormData): Promise<FormState> {
  try {
    await auth.resetPassword(database(), { ...fields<object>(data), token }, await currentRequest());
  } catch (error) {
    return toFormState(error);
  }
  redirect("/login?reset=1");
}

export async function acceptInvitationAction(
  token: string,
  _state: FormState,
  data: FormData,
): Promise<FormState> {
  try {
    const session = await auth.acceptInvitation(
      database(),
      { ...fields<object>(data), token },
      await currentRequest(),
    );
    await setSessionCookie(session.token, session.expiresAt);
  } catch (error) {
    return toFormState(error);
  }
  redirect("/");
}

/** Signed in, the choice is saved on the account; otherwise in a cookie. */
export async function chooseLocale(locale: string) {
  if (!isLocale(locale)) return;
  if (await currentSession()) await setLocale(await requireCtx(), locale);
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 31_536_000,
    sameSite: "lax",
    httpOnly: true,
  });
  revalidatePath("/", "layout");
}
