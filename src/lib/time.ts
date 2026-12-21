import { DateTime } from "luxon";

/*
 * Two kinds of time, never mixed:
 * - an instant (`Date`, stored as timestamptz), always read in the clinic's time zone;
 * - a calendar day (`YYYY-MM-DD`), which has no time zone once it has been decided.
 */
export type Day = string;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: unknown): value is Day {
  return typeof value === "string" && DAY.test(value) && DateTime.fromISO(value, { zone: "utc" }).isValid;
}

/** The calendar day an instant falls on in the clinic. */
export function dayOf(instant: Date, zone: string): Day {
  return DateTime.fromJSDate(instant, { zone }).toFormat("yyyy-MM-dd");
}

export function today(zone: string, now = new Date()): Day {
  return dayOf(now, zone);
}

export function addDays(day: Day, days: number): Day {
  return DateTime.fromISO(day, { zone: "utc" }).plus({ days }).toFormat("yyyy-MM-dd");
}

/** End-of-month safe: 31 January + 1 month is 28 (or 29) February. */
export function addMonths(day: Day, months: number): Day {
  return DateTime.fromISO(day, { zone: "utc" }).plus({ months }).toFormat("yyyy-MM-dd");
}

/** Whole calendar days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: Day, to: Day): number {
  const utc = { zone: "utc" };
  return Math.round(DateTime.fromISO(to, utc).diff(DateTime.fromISO(from, utc), "days").days);
}

/** 1 = Monday … 7 = Sunday. */
export function weekday(day: Day): number {
  return DateTime.fromISO(day, { zone: "utc" }).weekday;
}

export function startOfWeek(day: Day): Day {
  return addDays(day, 1 - weekday(day));
}

export function startOfMonth(day: Day): Day {
  return `${day.slice(0, 7)}-01`;
}

/** First instant of a clinic day, and first instant of the next one. */
export function dayRange(day: Day, zone: string): { start: Date; end: Date } {
  return rangeOf(day, day, zone);
}

/** Instants covering the clinic days `from`..`to`, both included. */
export function rangeOf(from: Day, to: Day, zone: string): { start: Date; end: Date } {
  return {
    start: DateTime.fromISO(from, { zone }).startOf("day").toJSDate(),
    end: DateTime.fromISO(to, { zone }).plus({ days: 1 }).startOf("day").toJSDate(),
  };
}

/** Clinic wall-clock time to an instant. Returns null for a time that does not exist (spring clock change). */
export function wallClockToInstant(day: Day, time: string, zone: string): Date | null {
  const at = DateTime.fromISO(`${day}T${time}`, { zone });
  return at.isValid && at.toFormat("HH:mm") === time ? at.toJSDate() : null;
}

/** Wall-clock `HH:mm` of an instant in the clinic. */
export function timeOf(instant: Date, zone: string): string {
  return DateTime.fromJSDate(instant, { zone }).toFormat("HH:mm");
}

/** Minutes since midnight of a `HH:mm` clock time. */
export function minutesOf(time: string): number {
  const [h = 0, m = 0] = time.split(":").map(Number);
  return h * 60 + m;
}

export function ageOn(birthDate: Day, day: Day): number {
  return Math.floor(DateTime.fromISO(day).diff(DateTime.fromISO(birthDate), "years").years);
}
