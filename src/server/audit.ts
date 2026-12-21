import { and, asc, desc, eq, sql } from "drizzle-orm";
import { sha256 } from "./crypto";
import { type Executor, t, type Transaction } from "./db";

export interface AuditEntry {
  action: string;
  entity: string;
  entityId?: string | null;
  patientId?: string | null;
  /** Field changes or context. Never put note bodies, secrets or tokens here. */
  changes?: Record<string, unknown>;
  reason?: string | null;
}

export interface AuditOrigin {
  clinicId: string;
  actorType: "user" | "agent" | "system";
  actorId: string | null;
  tokenId: string | null;
  ip: string | null;
  userAgent: string | null;
  requestId: string;
  at: Date;
}

const GENESIS = "0".repeat(64);

/** JSON with sorted keys, so a row hashes the same after a round trip through jsonb. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

type AuditRow = typeof t.auditLog.$inferSelect;

function hashRow(row: Omit<AuditRow, "id" | "hash">): string {
  return sha256(canonicalJson({ ...row, at: row.at.toISOString() }));
}

/**
 * Appends rows to the clinic's hash chain. Call it last in a transaction: it holds a per-clinic lock until
 * commit so that two writers never extend the same row.
 */
export async function appendAudit(tx: Transaction, origin: AuditOrigin, entries: AuditEntry[]) {
  if (entries.length === 0) return;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`audit:${origin.clinicId}`}, 0))`);
  const [last] = await tx
    .select({ seq: t.auditLog.seq, hash: t.auditLog.hash })
    .from(t.auditLog)
    .where(eq(t.auditLog.clinicId, origin.clinicId))
    .orderBy(desc(t.auditLog.seq))
    .limit(1);
  let seq = last?.seq ?? 0;
  let prevHash = last?.hash ?? GENESIS;
  const rows = entries.map((entry) => {
    const row = {
      ...origin,
      seq: ++seq,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      patientId: entry.patientId ?? null,
      // The same round trip jsonb does: dates become strings, undefined disappears.
      changes: JSON.parse(JSON.stringify(entry.changes ?? {})) as Record<string, unknown>,
      reason: entry.reason ?? null,
      prevHash,
    };
    const hash = hashRow(row);
    prevHash = hash;
    return { ...row, hash };
  });
  await tx.insert(t.auditLog).values(rows);
}

export type ChainResult = { ok: true; rows: number } | { ok: false; rows: number; brokenAtSeq: number };

/** Recomputes the whole chain. A changed, removed or inserted row breaks it from that point on. */
export async function verifyAuditChain(db: Executor, clinicId: string): Promise<ChainResult> {
  let seq = 0;
  let prevHash = GENESIS;
  for (;;) {
    const rows = await db
      .select()
      .from(t.auditLog)
      .where(and(eq(t.auditLog.clinicId, clinicId), sql`${t.auditLog.seq} > ${seq}`))
      .orderBy(asc(t.auditLog.seq))
      .limit(1000);
    if (rows.length === 0) return { ok: true, rows: seq };
    for (const { id: _id, hash, ...row } of rows) {
      if (row.seq !== seq + 1 || row.prevHash !== prevHash || hashRow(row) !== hash) {
        return { ok: false, rows: seq, brokenAtSeq: seq + 1 };
      }
      seq = row.seq;
      prevHash = hash;
    }
  }
}

/** Changed fields only, as `{ field: { from, to } }`. Fields in `hidden` are listed without their values. */
export function diff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
  hidden: (keyof T)[] = [],
) {
  const changes: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof T & string)[]) {
    if (after[key] === undefined || canonicalJson(before[key]) === canonicalJson(after[key])) continue;
    changes[key] = hidden.includes(key) ? "changed" : { from: before[key] ?? null, to: after[key] ?? null };
  }
  return changes;
}
