import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { LOCALES } from "@/lib/domain";
import { minutesOf } from "@/lib/time";
import { diff } from "@/server/audit";
import { authorize, type Ctx, write } from "@/server/context";
import { t } from "@/server/db";
import { AppError, pgError } from "@/server/errors";
import * as v from "@/server/validation";

const clinicInput = z
  .object({
    name: v.text(120),
    legalName: v.text(160),
    taxId: v.text(20),
    address: v.text(200),
    city: v.text(80),
    phone: v.text(30),
    email: v.email,
    sanitaryRegistry: z.preprocess(
      (x) => (typeof x === "string" ? x.trim() : ""),
      z.string().max(40, "too_long"),
    ),
    timezone: z.string().refine((zone) => Intl.supportedValuesOf("timeZone").includes(zone), "invalid"),
    defaultLocale: z.enum(LOCALES),
    opensAt: v.clock,
    closesAt: v.clock,
    leadSlaMinutes: v.integer(1, 1440),
    quoteValidityDays: v.integer(1, 365),
    firstVisitMaxDays: v.integer(1, 60),
  })
  .refine((c) => minutesOf(c.closesAt) > minutesOf(c.opensAt), { error: "invalid_time", path: ["closesAt"] });
export type ClinicInput = z.input<typeof clinicInput>;

export async function updateClinic(ctx: Ctx, input: ClinicInput) {
  authorize(ctx, "settings:manage");
  const data = clinicInput.parse(input);
  return write(ctx, async (w) => {
    await w.db.update(t.clinics).set(data).where(eq(t.clinics.id, w.clinic.id));
    w.audit({
      action: "clinic.updated",
      entity: "clinic",
      entityId: w.clinic.id,
      changes: diff<Record<string, unknown>>(w.clinic, data),
    });
  });
}

export async function saveChair(ctx: Ctx, id: string | null, input: { name: string; isActive?: unknown }) {
  authorize(ctx, "settings:manage");
  const data = z.object({ name: v.text(60), isActive: v.checkbox.default(true) }).parse(input);
  try {
    return await write(ctx, async (w) => {
      const rows = id
        ? await w.db
            .update(t.chairs)
            .set(data)
            .where(and(eq(t.chairs.id, v.uuid.parse(id)), eq(t.chairs.clinicId, w.clinic.id)))
            .returning()
        : await w.db
            .insert(t.chairs)
            .values({
              ...data,
              clinicId: w.clinic.id,
              // A new chair goes last.
              position: sql`(select coalesce(max(position), 0) + 1 from chairs where clinic_id = ${w.clinic.id})`,
            })
            .returning();
      if (!rows[0]) throw new AppError("not_found");
      w.audit({
        action: id ? "chair.updated" : "chair.created",
        entity: "chair",
        entityId: rows[0].id,
        changes: data,
      });
      return rows[0];
    });
  } catch (error) {
    if (pgError(error)?.constraint === "chairs_name_uq") throw new AppError("name_taken", {}, "name");
    throw error;
  }
}

/** Swaps a chair with the one above or below it. Inactive chairs count, so they keep their place. */
export async function moveChair(ctx: Ctx, id: string, direction: "up" | "down") {
  authorize(ctx, "settings:manage");
  const step = z.enum(["up", "down"]).parse(direction) === "up" ? -1 : 1;
  if (!v.uuid.safeParse(id).success) throw new AppError("not_found");
  return write(ctx, async (w) => {
    const chairs = await w.db
      .select({ id: t.chairs.id, position: t.chairs.position })
      .from(t.chairs)
      .where(eq(t.chairs.clinicId, w.clinic.id))
      .orderBy(asc(t.chairs.position), asc(t.chairs.name))
      .for("update");
    const index = chairs.findIndex((chair) => chair.id === id);
    if (index < 0) throw new AppError("not_found");
    const chair = chairs[index]!;
    const other = chairs[index + step];
    if (!other) return;
    const swap = (chairId: string, position: number) =>
      w.db
        .update(t.chairs)
        .set({ position })
        .where(and(eq(t.chairs.id, chairId), eq(t.chairs.clinicId, w.clinic.id)));
    await swap(chair.id, other.position);
    await swap(other.id, chair.position);
    w.audit({
      action: "chair.moved",
      entity: "chair",
      entityId: chair.id,
      changes: { position: { from: chair.position, to: other.position } },
    });
  });
}
