import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { API_SCOPES, type ApiScope } from "@/lib/domain";
import { type Actor, authorize, type Ctx, write } from "@/server/context";
import { keyedHash, randomToken } from "@/server/crypto";
import { type Database, t } from "@/server/db";
import { AppError } from "@/server/errors";
import { type Permission, permissionsOf, SCOPE_PERMISSION } from "@/server/permissions";
import * as v from "@/server/validation";
import { rolesOf } from "../auth/sessions";

const PREFIX = "dcrm_";
const hashToken = (token: string) => keyedHash("api-token", token);

const tokenInput = z.object({
  name: v.text(80),
  scopes: v.list(z.enum(API_SCOPES)).refine((scopes) => scopes.length > 0, "required"),
  expiresInDays: v.integer(1, 365).default(90),
});

/** Scopes the person may hand to an agent: never more than their own role allows. */
export function grantableScopes(ctx: Ctx): ApiScope[] {
  return API_SCOPES.filter((scope) => ctx.actor.permissions.has(SCOPE_PERMISSION[scope]));
}

/** Returns the token once. Only a keyed hash of it is stored. */
export async function createToken(ctx: Ctx, input: z.input<typeof tokenInput>) {
  authorize(ctx, "tokens:manage");
  const data = tokenInput.parse(input);
  const allowed = grantableScopes(ctx);
  if (data.scopes.some((scope) => !allowed.includes(scope)))
    throw new AppError("scope_not_allowed", {}, "scopes");
  const token = PREFIX + randomToken();
  return write(ctx, async (w) => {
    const expiresAt = new Date(w.now().getTime() + data.expiresInDays * 86_400_000);
    const [row] = await w.db
      .insert(t.apiTokens)
      .values({
        clinicId: w.clinic.id,
        userId: w.actor.userId!,
        name: data.name,
        prefix: token.slice(0, 10),
        tokenHash: hashToken(token),
        scopes: [...new Set(data.scopes)],
        expiresAt,
      })
      .returning({ id: t.apiTokens.id });
    w.audit({
      action: "token.created",
      entity: "api_token",
      entityId: row?.id,
      changes: { name: data.name, scopes: data.scopes, expiresAt },
    });
    return { id: row!.id, token };
  });
}

export async function listTokens(ctx: Ctx) {
  authorize(ctx, "tokens:manage");
  return ctx.db
    .select({
      id: t.apiTokens.id,
      name: t.apiTokens.name,
      prefix: t.apiTokens.prefix,
      scopes: t.apiTokens.scopes,
      expiresAt: t.apiTokens.expiresAt,
      lastUsedAt: t.apiTokens.lastUsedAt,
      revokedAt: t.apiTokens.revokedAt,
      owner: t.users.name,
    })
    .from(t.apiTokens)
    .innerJoin(t.users, eq(t.users.id, t.apiTokens.userId))
    .where(eq(t.apiTokens.clinicId, ctx.clinic.id))
    .orderBy(desc(t.apiTokens.createdAt));
}

export async function revokeToken(ctx: Ctx, id: string) {
  authorize(ctx, "tokens:manage");
  return write(ctx, async (w) => {
    const [row] = await w.db
      .update(t.apiTokens)
      .set({ revokedAt: w.now() })
      .where(
        and(
          eq(t.apiTokens.id, v.uuid.parse(id)),
          eq(t.apiTokens.clinicId, w.clinic.id),
          isNull(t.apiTokens.revokedAt),
        ),
      )
      .returning();
    if (!row) throw new AppError("not_found");
    w.audit({ action: "token.revoked", entity: "api_token", entityId: id, changes: { name: row.name } });
  });
}

/** Permissions of an agent: what its scopes need, and only if its owner still has them. */
export function agentPermissions(
  scopes: readonly ApiScope[],
  owner: ReadonlySet<Permission>,
): Set<Permission> {
  const wanted = new Set<Permission>(scopes.map((scope) => SCOPE_PERMISSION[scope]));
  if (scopes.includes("plans:read")) wanted.add("money:read");
  if (scopes.includes("patients:read-basic")) wanted.add("recall:read");
  return new Set([...wanted].filter((permission) => owner.has(permission)));
}

/** Resolves a bearer token. Null for anything unknown, expired, revoked or whose owner was deactivated. */
export async function authenticateToken(db: Database, token: string, now = new Date()) {
  if (!token.startsWith(PREFIX) || token.length > 100) return null;
  const [row] = await db
    .select({ token: t.apiTokens, user: t.users, clinic: t.clinics })
    .from(t.apiTokens)
    .innerJoin(t.users, eq(t.users.id, t.apiTokens.userId))
    .innerJoin(t.clinics, eq(t.clinics.id, t.apiTokens.clinicId))
    .where(
      and(
        eq(t.apiTokens.tokenHash, hashToken(token)),
        isNull(t.apiTokens.revokedAt),
        gt(t.apiTokens.expiresAt, now),
        eq(t.users.isActive, true),
      ),
    );
  if (!row) return null;
  const roles = await rolesOf(db, row.user.id);
  const actor: Actor = {
    type: "agent",
    userId: row.user.id,
    name: row.user.name,
    roles,
    permissions: agentPermissions(row.token.scopes, permissionsOf(roles)),
    token: { id: row.token.id, name: row.token.name, scopes: row.token.scopes },
  };
  await db.update(t.apiTokens).set({ lastUsedAt: now }).where(eq(t.apiTokens.id, row.token.id));
  return { actor, clinic: row.clinic };
}
