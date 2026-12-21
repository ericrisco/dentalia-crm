import { randomUUID } from "node:crypto";
import { type ApiScope, type Role } from "@/lib/domain";
import { appendAudit, type AuditEntry, type AuditOrigin } from "./audit";
import { type Database, type Executor, t, type Transaction } from "./db";
import { AppError } from "./errors";
import { type Permission, permissionsOf } from "./permissions";

export type Clinic = typeof t.clinics.$inferSelect;

export interface Actor {
  type: "user" | "agent" | "system";
  /** For an agent, the person who owns the token. Null only for the system (webhooks, jobs). */
  userId: string | null;
  name: string;
  roles: readonly Role[];
  permissions: ReadonlySet<Permission>;
  token?: { id: string; name: string; scopes: readonly ApiScope[] };
}

export interface RequestInfo {
  ip: string | null;
  userAgent: string | null;
  requestId: string;
}

/** Everything a service needs to know about who is asking. Services take it as their first argument. */
export interface Ctx {
  db: Executor;
  clinic: Clinic;
  actor: Actor;
  request: RequestInfo;
  now: () => Date;
}

export interface ActivityEntry {
  type: string;
  patientId?: string | null;
  leadId?: string | null;
  planId?: string | null;
  payload?: Record<string, string | number | boolean | null>;
  occurredAt?: Date;
  /** The change was proposed by an AI agent and approved by the actor. */
  viaAgent?: boolean;
}

/** Context inside a write. Audit rows and activities commit or roll back with the change itself. */
export interface WriteCtx extends Ctx {
  db: Transaction;
  audit: (entry: AuditEntry) => void;
  activity: (entry: ActivityEntry) => void;
}

export function can(ctx: Ctx, permission: Permission): boolean {
  return ctx.actor.permissions.has(permission);
}

export function authorize(ctx: Ctx, permission: Permission): void {
  if (!can(ctx, permission)) throw new AppError("forbidden");
}

function originOf(ctx: Ctx): AuditOrigin {
  return {
    clinicId: ctx.clinic.id,
    actorType: ctx.actor.type,
    actorId: ctx.actor.userId,
    tokenId: ctx.actor.token?.id ?? null,
    ...ctx.request,
    at: ctx.now(),
  };
}

/**
 * Runs a write in one transaction and records its audit rows and activities in the same transaction.
 * Services may call each other: a nested call joins the outer transaction.
 */
export async function write<T>(ctx: Ctx | WriteCtx, run: (ctx: WriteCtx) => Promise<T>): Promise<T> {
  if ("audit" in ctx) return run(ctx);
  return (ctx.db as Database).transaction(async (tx) => {
    const audits: AuditEntry[] = [];
    const activities: ActivityEntry[] = [];
    const result = await run({
      ...ctx,
      db: tx,
      audit: (entry) => void audits.push(entry),
      activity: (entry) => void activities.push(entry),
    });
    if (activities.length > 0) {
      await tx.insert(t.activities).values(
        activities.map((entry) => ({
          clinicId: ctx.clinic.id,
          actorId: ctx.actor.userId,
          occurredAt: ctx.now(),
          ...entry,
        })),
      );
    }
    await appendAudit(tx, originOf(ctx), audits);
    return result;
  });
}

/** Records a read that must leave a trace: opening a patient, reading clinical notes, exporting. */
export async function auditRead(ctx: Ctx, entry: AuditEntry) {
  await write(ctx, async (w) => w.audit(entry));
}

export function systemActor(name: string, permissions: Permission[]): Actor {
  return { type: "system", userId: null, name, roles: [], permissions: new Set(permissions) };
}

export function userActor(user: { id: string; name: string; roles: Role[] }): Actor {
  return {
    type: "user",
    userId: user.id,
    name: user.name,
    roles: user.roles,
    permissions: permissionsOf(user.roles),
  };
}

export const noRequest = (): RequestInfo => ({ ip: null, userAgent: null, requestId: randomUUID() });
