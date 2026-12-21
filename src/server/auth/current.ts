import "server-only";
import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { type Ctx, type RequestInfo, userActor } from "@/server/context";
import { database } from "@/server/db";
import { env } from "@/server/env";
import { type Permission } from "@/server/permissions";
import { readSession } from "./sessions";

const secure = () => env().APP_URL.startsWith("https://");
/** `__Host-` ties the cookie to this exact host over HTTPS. Browsers refuse the prefix on plain HTTP. */
const cookieName = () => (secure() ? "__Host-dentalia_session" : "dentalia_session");

export async function setSessionCookie(token: string, expires: Date) {
  (await cookies()).set(cookieName(), token, {
    httpOnly: true,
    secure: secure(),
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete({ name: cookieName(), secure: secure(), path: "/" });
}

export const sessionToken = async () => (await cookies()).get(cookieName())?.value ?? null;

/** Client address. X-Forwarded-For counts only behind a proxy the operator says to trust. */
export function requestInfo(headerList: Headers): RequestInfo {
  const forwarded = env().TRUST_PROXY === "true" ? headerList.get("x-forwarded-for") : null;
  return {
    ip: forwarded?.split(",").at(-1)?.trim() || null,
    userAgent: headerList.get("user-agent")?.slice(0, 300) ?? null,
    requestId: randomUUID(),
  };
}

export const currentRequest = async () => requestInfo(await headers());

export const currentSession = cache(async () => {
  const token = await sessionToken();
  return token ? readSession(database(), token) : null;
});

/** Context of the signed-in person, or a redirect to the login page. */
export const requireCtx = cache(async (): Promise<Ctx> => {
  const session = await currentSession();
  if (!session) redirect("/login");
  return {
    db: database(),
    clinic: session.clinic,
    actor: userActor({ id: session.user.id, name: session.user.name, roles: session.roles }),
    request: await currentRequest(),
    now: () => new Date(),
  };
});

/** For pages: renders the "no permission" screen with status 403 when the role does not allow it. */
export async function requirePage(permission: Permission): Promise<Ctx> {
  const ctx = await requireCtx();
  if (!ctx.actor.permissions.has(permission)) forbidden();
  return ctx;
}
