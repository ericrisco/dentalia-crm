import { z } from "zod";
import { parseAmount } from "@/lib/money";
import { isDay } from "@/lib/time";

/*
 * Zod building blocks shared by services. They accept what an HTML form sends (strings, "on", empty text)
 * and what code or tests send (typed values), and always produce the same clean types.
 */
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const trimmed = (v: unknown) => (typeof v === "string" ? v.trim() : v);

export const text = (max = 200) =>
  z.preprocess(trimmed, z.string({ error: "required" }).min(1, "required").max(max, "too_long"));
export const optionalText = (max = 200) =>
  z.preprocess((v) => blankToUndefined(trimmed(v)) ?? null, z.string().max(max, "too_long").nullable());
export const uuid = z.uuid("invalid");
export const optionalUuid = z.preprocess((v) => blankToUndefined(v) ?? null, z.uuid("invalid").nullable());
export const day = z.string({ error: "required" }).refine(isDay, "invalid_date");
export const optionalDay = z.preprocess(
  (v) => blankToUndefined(v) ?? null,
  z.string().refine(isDay, "invalid_date").nullable(),
);
export const clock = z.string({ error: "required" }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, "invalid_time");
export const checkbox = z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean());
export const email = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
  z.email("invalid_email").max(254, "too_long"),
);
export const optionalEmail = z.preprocess(
  (v) => (typeof v === "string" ? blankToUndefined(v.trim().toLowerCase()) : v) ?? null,
  z.email("invalid_email").max(254, "too_long").nullable(),
);
export const optionalPhone = z.preprocess(
  (v) => blankToUndefined(trimmed(v)) ?? null,
  z
    .string()
    .regex(/^[+\d][\d\s().-]{5,24}$/, "invalid_phone")
    .nullable(),
);
export const integer = (min: number, max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
    z.number({ error: "required" }).int("invalid_number").min(min, "out_of_range").max(max, "out_of_range"),
  );
/** Integer cents. A string is read as a typed amount ("1.234,56"). */
export const cents = z.preprocess(
  (v) => (typeof v === "string" ? (parseAmount(v) ?? Number.NaN) : v),
  z
    .number({ error: "invalid_amount" })
    .int("invalid_amount")
    .min(0, "invalid_amount")
    .max(100_000_000, "invalid_amount"),
);
export const positiveCents = cents.refine((v) => v > 0, "invalid_amount");
/** Percentage typed by a person, stored in basis points: "12,5" → 1250. */
export const percentBps = z.preprocess(
  (v) => (typeof v === "string" ? Math.round(Number(v.replace(",", ".") || "0") * 100) : v),
  z
    .number({ error: "invalid_number" })
    .int("invalid_number")
    .min(0, "out_of_range")
    .max(10_000, "out_of_range"),
);
export const list = <T extends z.ZodType>(item: T) =>
  z.preprocess((v) => (v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v]), z.array(item));
export const optionalEnum = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => blankToUndefined(v) ?? null, z.enum(values, "invalid").nullable());

export const PAGE_SIZE = 25;
export const page = z.coerce.number().int().min(1).max(10_000).catch(1);
