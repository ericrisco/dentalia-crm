import { and, eq, lt, sql } from "drizzle-orm";
import { keyedHash } from "./crypto";
import { type Executor, t } from "./db";
import { AppError } from "./errors";

export interface Limit {
  /** What is being limited, e.g. `login:email`. */
  name: string;
  max: number;
  windowSeconds: number;
}

const bucket = (limit: Limit, now: Date) =>
  new Date(Math.floor(now.getTime() / (limit.windowSeconds * 1000)) * limit.windowSeconds * 1000);
const keyOf = (limit: Limit, subject: string) => `${limit.name}:${keyedHash("rate-limit", subject)}`;

function tooMany(limit: Limit, now: Date): AppError {
  const waitMs = bucket(limit, now).getTime() + limit.windowSeconds * 1000 - now.getTime();
  return new AppError("too_many_attempts", { minutes: Math.max(1, Math.ceil(waitMs / 60_000)) });
}

/** Counts one use. Atomic, so parallel requests cannot slip through. */
async function countUse(db: Executor, limit: Limit, subject: string, now: Date): Promise<number> {
  const windowStart = bucket(limit, now);
  const [row] = await db
    .insert(t.rateLimits)
    .values({ key: keyOf(limit, subject), windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [t.rateLimits.key, t.rateLimits.windowStart],
      set: { count: sql`${t.rateLimits.count} + 1` },
    })
    .returning({ count: t.rateLimits.count });
  if (row && row.count === 1) {
    await db.delete(t.rateLimits).where(lt(t.rateLimits.windowStart, new Date(now.getTime() - 86_400_000)));
  }
  return row?.count ?? 1;
}

/** Counts one use and throws once the window is full. `onFull` runs only for the first use that is refused. */
export async function consume(
  db: Executor,
  limit: Limit,
  subject: string,
  now = new Date(),
  onFull?: () => Promise<unknown>,
): Promise<void> {
  const uses = await countUse(db, limit, subject, now);
  if (uses === limit.max + 1) await onFull?.();
  if (uses > limit.max) throw tooMany(limit, now);
}

export async function resetLimit(db: Executor, limit: Limit, subject: string, now = new Date()) {
  await db
    .delete(t.rateLimits)
    .where(
      and(eq(t.rateLimits.key, keyOf(limit, subject)), eq(t.rateLimits.windowStart, bucket(limit, now))),
    );
}
