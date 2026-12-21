import { eq, or, type SQL, sql } from "drizzle-orm";
import { can, type Ctx } from "@/server/context";
import { t } from "@/server/db";
import { seesOnlyOwnPatients } from "@/server/permissions";

/*
 * Row scope of the person asking. Every query on these tables combines the clinic condition with it.
 * `undefined` adds nothing to a drizzle `and(...)`, so staff with full access are not filtered further.
 */
export const isScoped = (ctx: Ctx) => seesOnlyOwnPatients(ctx.actor.roles);
const me = (ctx: Ctx) => ctx.actor.userId ?? "00000000-0000-0000-0000-000000000000";

/** Condition for a patient id column: own plans or own appointments. */
export function ownPatient(ctx: Ctx, patientId: SQL | typeof t.patients.id): SQL | undefined {
  if (!isScoped(ctx)) return undefined;
  return sql`(exists (select 1 from ${t.treatmentPlans} sp where sp.patient_id = ${patientId} and sp.dentist_id = ${me(ctx)})
    or exists (select 1 from ${t.appointments} sa where sa.patient_id = ${patientId} and sa.professional_id = ${me(ctx)}))`;
}

export const ownPlan = (ctx: Ctx) => (isScoped(ctx) ? eq(t.treatmentPlans.dentistId, me(ctx)) : undefined);
export const ownAppointment = (ctx: Ctx) =>
  isScoped(ctx) ? eq(t.appointments.professionalId, me(ctx)) : undefined;
export const ownTask = (ctx: Ctx) =>
  isScoped(ctx) ? or(eq(t.tasks.assigneeId, me(ctx)), eq(t.tasks.createdBy, me(ctx))) : undefined;

/** The same data with every amount at zero, for the roles that see the treatment but not the money. */
export function hideMoney<T>(ctx: Ctx, value: T): T {
  if (can(ctx, "money:read")) return value;
  const blank = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(blank);
    if (item === null || typeof item !== "object" || item instanceof Date) return item;
    return Object.fromEntries(
      Object.entries(item).map(([key, inner]) => [
        key,
        /(Cents|Bps)$/.test(key) && typeof inner === "number" ? 0 : blank(inner),
      ]),
    );
  };
  return blank(value) as T;
}
