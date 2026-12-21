import { and, asc, eq, gte, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { RECALL_TYPES, SPECIALTIES, UNITS, VAT_REGIMES } from "@/lib/domain";
import { today } from "@/lib/time";
import { diff } from "@/server/audit";
import { authorize, type Ctx, write } from "@/server/context";
import { t } from "@/server/db";
import { AppError, pgError } from "@/server/errors";
import * as v from "@/server/validation";

export const procedureInput = z.object({
  code: z.preprocess(
    (x) => (typeof x === "string" ? x.trim().toUpperCase() : x),
    z.string({ error: "required" }).regex(/^[A-Z0-9-]{2,16}$/, "invalid_code"),
  ),
  nameEn: v.text(120),
  nameEs: v.text(120),
  specialty: z.enum(SPECIALTIES, "required"),
  unit: z.enum(UNITS, "required"),
  durationMinutes: v.integer(5, 480),
  sessions: v.integer(1, 60).default(1),
  hygienistAllowed: v.checkbox.default(false),
  labRequired: v.checkbox.default(false),
  vatRegime: z.enum(VAT_REGIMES).default("exempt_health"),
  recallType: v.optionalEnum(RECALL_TYPES).default(null),
  recallMonths: z
    .preprocess((x) => (x === "" || x === undefined ? null : x), v.integer(1, 60).nullable())
    .default(null),
  isActive: v.checkbox.default(true),
});
export type ProcedureInput = z.input<typeof procedureInput>;

export async function listProcedures(
  ctx: Ctx,
  filters: { q?: string; specialty?: string; activeOnly?: boolean } = {},
) {
  authorize(ctx, "catalogue:read");
  const q = filters.q?.trim();
  const pattern = `%${(q ?? "").replace(/[\\%_]/g, "\\$&")}%`;
  const specialty = SPECIALTIES.find((s) => s === filters.specialty);
  return ctx.db
    .select()
    .from(t.procedures)
    .where(
      and(
        eq(t.procedures.clinicId, ctx.clinic.id),
        q
          ? or(
              ilike(t.procedures.code, pattern),
              ilike(t.procedures.nameEn, pattern),
              ilike(t.procedures.nameEs, pattern),
            )
          : undefined,
        specialty ? eq(t.procedures.specialty, specialty) : undefined,
        filters.activeOnly ? eq(t.procedures.isActive, true) : undefined,
      ),
    )
    .orderBy(asc(t.procedures.specialty), asc(t.procedures.code));
}

export async function findProcedure(ctx: Ctx, id: string) {
  const [row] = z.uuid().safeParse(id).success
    ? await ctx.db
        .select()
        .from(t.procedures)
        .where(and(eq(t.procedures.id, id), eq(t.procedures.clinicId, ctx.clinic.id)))
    : [];
  if (!row) throw new AppError("not_found");
  return row;
}

export async function saveProcedure(ctx: Ctx, id: string | null, input: ProcedureInput) {
  authorize(ctx, "catalogue:write");
  const data = procedureInput.parse(input);
  try {
    return await write(ctx, async (w) => {
      if (id === null) {
        const [row] = await w.db
          .insert(t.procedures)
          .values({ ...data, clinicId: w.clinic.id })
          .returning({ id: t.procedures.id });
        if (!row) throw new AppError("conflict");
        w.audit({
          action: "procedure.created",
          entity: "procedure",
          entityId: row.id,
          changes: { code: data.code },
        });
        return row.id;
      }
      const before = await findProcedure(w, id);
      await w.db.update(t.procedures).set(data).where(eq(t.procedures.id, id));
      w.audit({
        action: "procedure.updated",
        entity: "procedure",
        entityId: id,
        changes: diff<Record<string, unknown>>(before, data),
      });
      return id;
    });
  } catch (error) {
    if (pgError(error)?.constraint === "procedures_code_uq") throw new AppError("name_taken", {}, "code");
    throw error;
  }
}

export async function listInsurers(ctx: Ctx) {
  return ctx.db
    .select()
    .from(t.insurers)
    .where(eq(t.insurers.clinicId, ctx.clinic.id))
    .orderBy(asc(t.insurers.name), asc(t.insurers.planName));
}

export async function listPriceLists(ctx: Ctx) {
  authorize(ctx, "catalogue:read");
  return ctx.db
    .select({ list: t.priceLists, insurer: t.insurers })
    .from(t.priceLists)
    .leftJoin(t.insurers, eq(t.insurers.id, t.priceLists.insurerId))
    .where(eq(t.priceLists.clinicId, ctx.clinic.id))
    .orderBy(sql`${t.insurers.name} nulls first`, asc(t.priceLists.name));
}

const priceListInput = z
  .object({
    name: v.text(80),
    insurerName: v.optionalText(80).default(null),
    insurerPlan: v.optionalText(80).default(null),
    validFrom: v.day,
    validTo: v.optionalDay.default(null),
  })
  .refine((l) => !l.validTo || l.validTo >= l.validFrom, { error: "invalid_date", path: ["validTo"] })
  .refine((l) => (l.insurerName === null) === (l.insurerPlan === null), {
    error: "required",
    path: ["insurerPlan"],
  });

export async function createPriceList(ctx: Ctx, input: z.input<typeof priceListInput>) {
  authorize(ctx, "catalogue:write");
  const { insurerName, insurerPlan, ...data } = priceListInput.parse(input);
  return write(ctx, async (w) => {
    let insurerId: string | null = null;
    if (insurerName && insurerPlan) {
      const match = and(
        eq(t.insurers.clinicId, w.clinic.id),
        eq(t.insurers.name, insurerName),
        eq(t.insurers.planName, insurerPlan),
      );
      await w.db
        .insert(t.insurers)
        .values({ clinicId: w.clinic.id, name: insurerName, planName: insurerPlan })
        .onConflictDoNothing();
      insurerId = (await w.db.select({ id: t.insurers.id }).from(t.insurers).where(match))[0]?.id ?? null;
    }
    const [row] = await w.db
      .insert(t.priceLists)
      .values({ ...data, insurerId, clinicId: w.clinic.id })
      .returning();
    if (!row) throw new AppError("conflict");
    w.audit({
      action: "price_list.created",
      entity: "price_list",
      entityId: row.id,
      changes: { name: data.name },
    });
    return row;
  });
}

async function findPriceList(ctx: Ctx, id: string) {
  const [row] = z.uuid().safeParse(id).success
    ? await ctx.db
        .select()
        .from(t.priceLists)
        .where(and(eq(t.priceLists.id, id), eq(t.priceLists.clinicId, ctx.clinic.id)))
    : [];
  if (!row) throw new AppError("not_found");
  return row;
}

/** Every active procedure with its price in this list, or null when the list does not price it. */
export async function priceListItems(ctx: Ctx, priceListId: string) {
  authorize(ctx, "catalogue:read");
  const list = await findPriceList(ctx, priceListId);
  const items = await ctx.db
    .select({ procedure: t.procedures, item: t.priceListItems })
    .from(t.procedures)
    .leftJoin(
      t.priceListItems,
      and(eq(t.priceListItems.procedureId, t.procedures.id), eq(t.priceListItems.priceListId, list.id)),
    )
    .where(and(eq(t.procedures.clinicId, ctx.clinic.id), eq(t.procedures.isActive, true)))
    .orderBy(asc(t.procedures.specialty), asc(t.procedures.code));
  return { list, items };
}

const priceInput = z.object({ procedureId: v.uuid, price: v.cents, included: v.checkbox.default(false) });

export async function setPrice(ctx: Ctx, priceListId: string, input: z.input<typeof priceInput>) {
  authorize(ctx, "catalogue:write");
  const data = priceInput.parse(input);
  const priceCents = data.included ? 0 : data.price;
  return write(ctx, async (w) => {
    const list = await findPriceList(w, priceListId);
    const procedure = await findProcedure(w, data.procedureId);
    const [before] = await w.db
      .select()
      .from(t.priceListItems)
      .where(and(eq(t.priceListItems.priceListId, list.id), eq(t.priceListItems.procedureId, procedure.id)));
    await w.db
      .insert(t.priceListItems)
      .values({
        clinicId: w.clinic.id,
        priceListId: list.id,
        procedureId: procedure.id,
        priceCents,
        included: data.included,
      })
      .onConflictDoUpdate({
        target: [t.priceListItems.priceListId, t.priceListItems.procedureId],
        set: { priceCents, included: data.included },
      });
    w.audit({
      action: "price.updated",
      entity: "price_list",
      entityId: list.id,
      changes: {
        procedure: procedure.code,
        priceCents: { from: before?.priceCents ?? null, to: priceCents },
        included: data.included,
      },
    });
  });
}

/** Lists that may price a new quote line today: the private tariff plus the patient's insurer list. */
export async function usablePriceLists(ctx: Ctx, insurerId: string | null) {
  authorize(ctx, "catalogue:read");
  const day = today(ctx.clinic.timezone, ctx.now());
  return ctx.db
    .select()
    .from(t.priceLists)
    .where(
      and(
        eq(t.priceLists.clinicId, ctx.clinic.id),
        eq(t.priceLists.isActive, true),
        lte(t.priceLists.validFrom, day),
        or(isNull(t.priceLists.validTo), gte(t.priceLists.validTo, day)),
        insurerId
          ? or(isNull(t.priceLists.insurerId), eq(t.priceLists.insurerId, insurerId))
          : isNull(t.priceLists.insurerId),
      ),
    )
    .orderBy(sql`${t.priceLists.insurerId} nulls first`, asc(t.priceLists.name));
}

/** Prices of several lists at once, as `{ listId: { procedureId: cents } }`, for the quote editor. */
export async function priceMap(ctx: Ctx, listIds: string[]): Promise<Record<string, Record<string, number>>> {
  authorize(ctx, "catalogue:read");
  if (listIds.length === 0) return {};
  const rows = await ctx.db
    .select()
    .from(t.priceListItems)
    .where(and(eq(t.priceListItems.clinicId, ctx.clinic.id), inArray(t.priceListItems.priceListId, listIds)));
  const map: Record<string, Record<string, number>> = {};
  for (const row of rows) (map[row.priceListId] ??= {})[row.procedureId] = row.priceCents;
  return map;
}
