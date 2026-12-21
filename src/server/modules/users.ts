import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { LOCALES, type Role, ROLES } from "@/lib/domain";
import { authorize, type Ctx, write, type WriteCtx } from "@/server/context";
import { randomToken, sha256 } from "@/server/crypto";
import { type Database, t } from "@/server/db";
import { AppError } from "@/server/errors";
import { sendMail } from "@/server/mail";
import * as v from "@/server/validation";
import { checkPassword, hashPassword, newPassword } from "../auth/password";
import { endAllSessions, rolesOf } from "../auth/sessions";

const INVITATION_DAYS = 7;

export async function listUsers(ctx: Ctx) {
  authorize(ctx, "users:manage");
  const { rows } = await ctx.db.execute<{
    id: string;
    name: string;
    email: string;
    isActive: boolean;
    roles: Role[];
    lastSeenAt: string | null;
  }>(sql`
    select u.id, u.name, u.email, u.is_active as "isActive",
      coalesce(array_agg(r.role order by r.role) filter (where r.role is not null), '{}') as roles,
      (select max(at) from audit_log a where a.actor_id = u.id and a.action = 'login.succeeded') as "lastSeenAt"
    from users u left join user_roles r on r.user_id = u.id
    where u.clinic_id = ${ctx.clinic.id}
    group by u.id order by u.is_active desc, u.name`);
  return rows;
}

/** Names for owner pickers and filters. Available to every signed-in person. */
export async function staffOptions(ctx: Ctx) {
  return ctx.db
    .select({ id: t.users.id, name: t.users.name })
    .from(t.users)
    .where(and(eq(t.users.clinicId, ctx.clinic.id), eq(t.users.isActive, true)))
    .orderBy(asc(t.users.name));
}

export async function listInvitations(ctx: Ctx) {
  authorize(ctx, "users:manage");
  return ctx.db
    .select({
      id: t.invitations.id,
      email: t.invitations.email,
      name: t.invitations.name,
      roles: t.invitations.roles,
      expiresAt: t.invitations.expiresAt,
    })
    .from(t.invitations)
    .where(
      and(
        eq(t.invitations.clinicId, ctx.clinic.id),
        isNull(t.invitations.acceptedAt),
        isNull(t.invitations.revokedAt),
        gt(t.invitations.expiresAt, ctx.now()),
      ),
    )
    .orderBy(asc(t.invitations.expiresAt));
}

const rolesInput = z.preprocess(
  (x) => (Array.isArray(x) ? x : x ? [x] : []),
  z.array(z.enum(ROLES)).min(1, "required").max(ROLES.length),
);

/** Only an owner hands out or takes away ownership, so a manager cannot promote anyone above themselves. */
function guardOwnership(ctx: Ctx, before: readonly Role[], after: readonly Role[]) {
  if (before.includes("owner") !== after.includes("owner") && !ctx.actor.roles.includes("owner"))
    throw new AppError("forbidden");
}

export async function inviteUser(
  ctx: Ctx,
  input: { email: string; name: string; roles: unknown },
  appUrl: string,
) {
  authorize(ctx, "users:manage");
  const data = z.object({ email: v.email, name: v.text(120), roles: rolesInput }).parse(input);
  guardOwnership(ctx, [], data.roles);
  const token = randomToken();
  await write(ctx, async (w) => {
    const [taken] = await w.db
      .select({ id: t.users.id })
      .from(t.users)
      .where(eq(sql`lower(${t.users.email})`, data.email));
    if (taken) throw new AppError("email_taken", {}, "email");
    // A new invitation replaces the previous one for the same address.
    await w.db
      .update(t.invitations)
      .set({ revokedAt: w.now() })
      .where(
        and(
          eq(t.invitations.clinicId, w.clinic.id),
          eq(t.invitations.email, data.email),
          isNull(t.invitations.acceptedAt),
          isNull(t.invitations.revokedAt),
        ),
      );
    const [row] = await w.db
      .insert(t.invitations)
      .values({
        ...data,
        clinicId: w.clinic.id,
        tokenHash: sha256(token),
        invitedBy: w.actor.userId!,
        expiresAt: new Date(w.now().getTime() + INVITATION_DAYS * 86_400_000),
      })
      .returning();
    w.audit({
      action: "invitation.sent",
      entity: "invitation",
      entityId: row?.id,
      changes: { email: data.email, roles: data.roles },
    });
  });
  await sendMail({
    to: data.email,
    template: "invitation",
    locale: ctx.clinic.defaultLocale,
    params: {
      name: data.name,
      clinic: ctx.clinic.name,
      inviter: ctx.actor.name,
      url: `${appUrl}/invitation/${token}`,
    },
  });
}

export async function revokeInvitation(ctx: Ctx, id: string) {
  authorize(ctx, "users:manage");
  return write(ctx, async (w) => {
    const [row] = await w.db
      .update(t.invitations)
      .set({ revokedAt: w.now() })
      .where(
        and(
          eq(t.invitations.id, v.uuid.parse(id)),
          eq(t.invitations.clinicId, w.clinic.id),
          isNull(t.invitations.acceptedAt),
        ),
      )
      .returning();
    if (!row) throw new AppError("not_found");
    w.audit({ action: "invitation.revoked", entity: "invitation", entityId: id });
  });
}

async function findColleague(w: WriteCtx, id: string) {
  const [user] = z.uuid().safeParse(id).success
    ? await w.db
        .select()
        .from(t.users)
        .where(and(eq(t.users.id, id), eq(t.users.clinicId, w.clinic.id)))
    : [];
  if (!user) throw new AppError("not_found");
  // Nobody edits their own access: it needs a second person, and no one can lock themselves out.
  if (user.id === w.actor.userId) throw new AppError("cannot_change_self");
  return { user, roles: await rolesOf(w.db, id) };
}

async function guardLastOwner(w: WriteCtx) {
  const { rows } = await w.db.execute<{ n: string }>(sql`
    select count(*) as n from users u join user_roles r on r.user_id = u.id
    where u.clinic_id = ${w.clinic.id} and u.is_active and r.role = 'owner'`);
  if (Number(rows[0]?.n) === 0) throw new AppError("last_owner");
}

export async function setUserRoles(ctx: Ctx, id: string, input: unknown) {
  authorize(ctx, "users:manage");
  const roles = [...new Set(rolesInput.parse(input))];
  return write(ctx, async (w) => {
    const { roles: before } = await findColleague(w, id);
    guardOwnership(w, before, roles);
    await w.db.delete(t.userRoles).where(eq(t.userRoles.userId, id));
    await w.db.insert(t.userRoles).values(roles.map((role) => ({ clinicId: w.clinic.id, userId: id, role })));
    await guardLastOwner(w);
    w.audit({
      action: "user.roles_changed",
      entity: "user",
      entityId: id,
      changes: { roles: { from: before, to: roles } },
    });
  });
}

/** Deactivating someone ends their sessions and revokes their agent tokens at once. */
export async function setUserActive(ctx: Ctx, id: string, isActive: boolean) {
  authorize(ctx, "users:manage");
  return write(ctx, async (w) => {
    const { roles } = await findColleague(w, id);
    if (roles.includes("owner") && !w.actor.roles.includes("owner")) throw new AppError("forbidden");
    await w.db.update(t.users).set({ isActive }).where(eq(t.users.id, id));
    if (!isActive) {
      await guardLastOwner(w);
      await endAllSessions(w.db, id);
      await w.db
        .update(t.apiTokens)
        .set({ revokedAt: w.now() })
        .where(and(eq(t.apiTokens.userId, id), isNull(t.apiTokens.revokedAt)));
    }
    w.audit({ action: isActive ? "user.activated" : "user.deactivated", entity: "user", entityId: id });
  });
}

// ───────────────────────────────────────────────────────────── own profile

export async function setLocale(ctx: Ctx, locale: unknown) {
  const next = z.enum(LOCALES).parse(locale);
  await ctx.db.update(t.users).set({ locale: next }).where(eq(t.users.id, ctx.actor.userId!));
  return next;
}

export async function changePassword(ctx: Ctx, input: { current: string; password: string }) {
  const data = z
    .object({ current: z.string({ error: "required" }).min(1, "required").max(128), password: newPassword })
    .parse(input);
  const [user] = await (ctx.db as Database).select().from(t.users).where(eq(t.users.id, ctx.actor.userId!));
  if (!(await checkPassword(user?.passwordHash, data.current)))
    throw new AppError("bad_credentials", {}, "current");
  const passwordHash = await hashPassword(data.password);
  await write(ctx, async (w) => {
    await w.db.update(t.users).set({ passwordHash }).where(eq(t.users.id, user!.id));
    await endAllSessions(w.db, user!.id);
    w.audit({ action: "password.changed", entity: "user", entityId: user!.id });
  });
}
