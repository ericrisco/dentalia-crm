import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { type RequestInfo, userActor, write } from "@/server/context";
import { randomToken, sha256 } from "@/server/crypto";
import { type Database, t } from "@/server/db";
import { AppError } from "@/server/errors";
import { sendMail } from "@/server/mail";
import { consume, type Limit, resetLimit } from "@/server/rate-limit";
import { email, text } from "@/server/validation";
import { checkPassword, hashPassword, newPassword } from "./password";
import { createSession, endAllSessions, endSession, readSession, rolesOf } from "./sessions";

const LOGIN_BY_EMAIL: Limit = { name: "login:email", max: 5, windowSeconds: 15 * 60 };
const LOGIN_BY_IP: Limit = { name: "login:ip", max: 50, windowSeconds: 15 * 60 };
const RESET_BY_EMAIL: Limit = { name: "reset:email", max: 3, windowSeconds: 60 * 60 };
const RESET_BY_IP: Limit = { name: "reset:ip", max: 20, windowSeconds: 60 * 60 };
/** Shared by everyone whose address is unknown, so it has room for a whole clinic logging in at once. */
const LOGIN_UNKNOWN_IP: Limit = { name: "login:unknown-ip", max: 300, windowSeconds: 15 * 60 };
const RESET_UNKNOWN_IP: Limit = { name: "reset:unknown-ip", max: 60, windowSeconds: 60 * 60 };
const RESET_TTL_MS = 60 * 60 * 1000;

const credentials = z.object({
  email,
  password: z.string({ error: "required" }).min(1, "required").max(128, "too_long"),
});

/** Context for events that happen before anyone is signed in. */
async function authCtx(db: Database, user: typeof t.users.$inferSelect, request: RequestInfo, now: Date) {
  const [clinic] = await db.select().from(t.clinics).where(eq(t.clinics.id, user.clinicId));
  if (!clinic) throw new AppError("not_found");
  return {
    db,
    clinic,
    actor: userActor({ ...user, roles: await rolesOf(db, user.id) }),
    request,
    now: () => now,
  };
}

const findUser = async (db: Database, address: string) =>
  (
    await db
      .select()
      .from(t.users)
      .where(eq(sql`lower(${t.users.email})`, address))
  )[0];

export async function login(db: Database, input: unknown, request: RequestInfo, now = new Date()) {
  const { email: address, password } = credentials.parse(input);
  await consume(db, request.ip ? LOGIN_BY_IP : LOGIN_UNKNOWN_IP, request.ip ?? "all", now);
  const user = await findUser(db, address);
  // One row per window: the log cannot be erased, so a stranger must not be able to fill it.
  await consume(db, LOGIN_BY_EMAIL, address, now, async () => {
    if (user)
      await write(await authCtx(db, user, request, now), async (w) =>
        w.audit({ action: "login.throttled", entity: "user", entityId: user.id }),
      );
  });
  const valid = await checkPassword(user?.isActive ? user.passwordHash : null, password);
  if (!user || !valid) {
    if (user)
      await write(await authCtx(db, user, request, now), async (w) =>
        w.audit({ action: "login.failed", entity: "user", entityId: user.id }),
      );
    throw new AppError("bad_credentials");
  }
  await resetLimit(db, LOGIN_BY_EMAIL, address, now);
  return write(await authCtx(db, user, request, now), async (w) => {
    w.audit({ action: "login.succeeded", entity: "user", entityId: user.id });
    const session = await createSession(w.db, user.id, request, now);
    return { ...session, locale: user.locale };
  });
}

export async function logout(db: Database, token: string, request: RequestInfo, now = new Date()) {
  const current = await readSession(db, token, now);
  if (!current) return;
  await write(await authCtx(db, current.user, request, now), async (w) => {
    await endSession(w.db, token);
    w.audit({ action: "logout", entity: "user", entityId: current.user.id });
  });
}

/**
 * Looks the same from outside whether or not the account exists. The email is returned as a job for the caller
 * to run after it has answered, because the time it takes, or its failure, would give the account away.
 */
export async function requestPasswordReset(
  db: Database,
  input: unknown,
  request: RequestInfo,
  appUrl: string,
  now = new Date(),
): Promise<(() => Promise<void>) | null> {
  const { email: address } = z.object({ email }).parse(input);
  await consume(db, request.ip ? RESET_BY_IP : RESET_UNKNOWN_IP, request.ip ?? "all", now);
  await consume(db, RESET_BY_EMAIL, address, now);
  const user = await findUser(db, address);
  if (!user?.isActive) return null;
  const token = randomToken();
  await write(await authCtx(db, user, request, now), async (w) => {
    await w.db.insert(t.passwordResets).values({
      tokenHash: sha256(token),
      userId: user.id,
      expiresAt: new Date(now.getTime() + RESET_TTL_MS),
    });
    w.audit({ action: "password.reset_requested", entity: "user", entityId: user.id });
  });
  return () =>
    sendMail({
      to: user.email,
      template: "passwordReset",
      locale: user.locale,
      params: { name: user.name, url: `${appUrl}/reset-password/${token}` },
    });
}

export async function resetPassword(db: Database, input: unknown, request: RequestInfo, now = new Date()) {
  const { token, password } = z.object({ token: text(100), password: newPassword }).parse(input);
  const passwordHash = await hashPassword(password);
  const [row] = await db
    .select({ user: t.users })
    .from(t.passwordResets)
    .innerJoin(t.users, eq(t.users.id, t.passwordResets.userId))
    .where(eq(t.passwordResets.tokenHash, sha256(token)));
  if (!row) throw new AppError("link_expired");
  await write(await authCtx(db, row.user, request, now), async (w) => {
    const used = await w.db
      .update(t.passwordResets)
      .set({ usedAt: now })
      .where(
        and(
          eq(t.passwordResets.tokenHash, sha256(token)),
          isNull(t.passwordResets.usedAt),
          gt(t.passwordResets.expiresAt, now),
        ),
      )
      .returning({ userId: t.passwordResets.userId });
    if (used.length === 0 || !row.user.isActive) throw new AppError("link_expired");
    await w.db.update(t.users).set({ passwordHash }).where(eq(t.users.id, row.user.id));
    // Any other pending link stops working, and every open session ends.
    await w.db
      .update(t.passwordResets)
      .set({ usedAt: now })
      .where(and(eq(t.passwordResets.userId, row.user.id), isNull(t.passwordResets.usedAt)));
    await endAllSessions(w.db, row.user.id);
    w.audit({ action: "password.reset", entity: "user", entityId: row.user.id });
  });
}

export async function findInvitation(db: Database, token: string, now = new Date()) {
  const [row] = await db
    .select({ invitation: t.invitations, clinicName: t.clinics.name, locale: t.clinics.defaultLocale })
    .from(t.invitations)
    .innerJoin(t.clinics, eq(t.clinics.id, t.invitations.clinicId))
    .where(
      and(
        eq(t.invitations.tokenHash, sha256(token)),
        isNull(t.invitations.acceptedAt),
        isNull(t.invitations.revokedAt),
        gt(t.invitations.expiresAt, now),
      ),
    );
  return row ?? null;
}

export async function acceptInvitation(db: Database, input: unknown, request: RequestInfo, now = new Date()) {
  const data = z.object({ token: text(100), name: text(120), password: newPassword }).parse(input);
  const found = await findInvitation(db, data.token, now);
  if (!found) throw new AppError("link_expired");
  const { invitation } = found;
  const passwordHash = await hashPassword(data.password);
  if (await findUser(db, invitation.email)) throw new AppError("email_taken");
  return db.transaction(async (tx) => {
    // Claim the invitation first: two parallel requests cannot both use it.
    const claimed = await tx
      .update(t.invitations)
      .set({ acceptedAt: now })
      .where(
        and(
          eq(t.invitations.id, invitation.id),
          isNull(t.invitations.acceptedAt),
          isNull(t.invitations.revokedAt),
        ),
      )
      .returning({ id: t.invitations.id });
    if (claimed.length === 0) throw new AppError("link_expired");
    const [user] = await tx
      .insert(t.users)
      .values({
        clinicId: invitation.clinicId,
        email: invitation.email,
        name: data.name,
        passwordHash,
        locale: found.locale,
      })
      .returning();
    if (!user) throw new AppError("conflict");
    await tx
      .insert(t.userRoles)
      .values(invitation.roles.map((role) => ({ clinicId: invitation.clinicId, userId: user.id, role })));
    const [clinic] = await tx.select().from(t.clinics).where(eq(t.clinics.id, invitation.clinicId));
    if (!clinic) throw new AppError("not_found");
    const ctx = {
      db: tx,
      clinic,
      actor: userActor({ ...user, roles: invitation.roles }),
      request,
      now: () => now,
    };
    return write(ctx, async (w) => {
      w.audit({
        action: "invitation.accepted",
        entity: "user",
        entityId: user.id,
        changes: { roles: invitation.roles },
      });
      return createSession(w.db, user.id, request, now);
    });
  });
}
