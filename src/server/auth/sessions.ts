import { and, eq, gt } from "drizzle-orm";
import { type Role } from "@/lib/domain";
import { randomToken, sha256 } from "@/server/crypto";
import { type Executor, t } from "@/server/db";

export const IDLE_MS = 60 * 60 * 1000;
export const ABSOLUTE_MS = 12 * 60 * 60 * 1000;
/** Avoids a database write on every request. */
const TOUCH_MS = 60 * 1000;

export async function createSession(
  db: Executor,
  userId: string,
  origin: { ip: string | null; userAgent: string | null },
  now = new Date(),
) {
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + ABSOLUTE_MS);
  await db
    .insert(t.sessions)
    .values({ tokenHash: sha256(token), userId, createdAt: now, lastSeenAt: now, expiresAt, ...origin });
  return { token, expiresAt };
}

export async function readSession(db: Executor, token: string, now = new Date()) {
  const tokenHash = sha256(token);
  const [row] = await db
    .select({ session: t.sessions, user: t.users, clinic: t.clinics })
    .from(t.sessions)
    .innerJoin(t.users, eq(t.users.id, t.sessions.userId))
    .innerJoin(t.clinics, eq(t.clinics.id, t.users.clinicId))
    .where(
      and(
        eq(t.sessions.tokenHash, tokenHash),
        eq(t.users.isActive, true),
        gt(t.sessions.expiresAt, now),
        gt(t.sessions.lastSeenAt, new Date(now.getTime() - IDLE_MS)),
      ),
    );
  if (!row) return null;
  if (now.getTime() - row.session.lastSeenAt.getTime() > TOUCH_MS) {
    await db.update(t.sessions).set({ lastSeenAt: now }).where(eq(t.sessions.tokenHash, tokenHash));
  }
  return { ...row, roles: await rolesOf(db, row.user.id) };
}

export async function rolesOf(db: Executor, userId: string): Promise<Role[]> {
  const rows = await db
    .select({ role: t.userRoles.role })
    .from(t.userRoles)
    .where(eq(t.userRoles.userId, userId));
  return rows.map((row) => row.role);
}

export const endSession = (db: Executor, token: string) =>
  db.delete(t.sessions).where(eq(t.sessions.tokenHash, sha256(token)));

export const endAllSessions = (db: Executor, userId: string) =>
  db.delete(t.sessions).where(eq(t.sessions.userId, userId));
