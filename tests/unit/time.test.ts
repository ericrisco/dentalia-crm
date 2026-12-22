import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  dayOf,
  dayRange,
  daysBetween,
  isDay,
  startOfWeek,
  timeOf,
  wallClockToInstant,
  weekday,
} from "@/lib/time";

const MADRID = "Europe/Madrid";

describe("clinic days", () => {
  it("reads an instant in the clinic's zone, not in UTC", () => {
    expect(dayOf(new Date("2026-07-14T22:30:00Z"), MADRID)).toBe("2026-07-15");
    expect(timeOf(new Date("2026-07-14T22:30:00Z"), MADRID)).toBe("00:30");
  });
  it("gives the day of the autumn clock change 25 hours", () => {
    const { start, end } = dayRange("2026-10-25", MADRID);
    expect(end.getTime() - start.getTime()).toBe(25 * 3_600_000);
  });
  it("adds calendar days across a clock change", () => {
    expect(addDays("2026-10-24", 2)).toBe("2026-10-26");
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
  });
  it("steps one calendar day off the 25 and 23 hour days", () => {
    expect(addDays("2027-10-31", 1)).toBe("2027-11-01");
    expect(addDays("2027-11-01", -1)).toBe("2027-10-31");
    expect(addDays("2027-03-29", -1)).toBe("2027-03-28");
    expect(addDays("2027-03-28", 1)).toBe("2027-03-29");
    expect(addDays("2027-03-28", -1)).toBe("2027-03-27");
  });
  it("keeps month ends valid", () => expect(addMonths("2026-01-31", 1)).toBe("2026-02-28"));
  it("starts weeks on Monday", () => {
    expect(weekday("2026-01-18")).toBe(7);
    expect(startOfWeek("2026-01-18")).toBe("2026-01-12");
  });
  it("rejects days that do not exist", () => {
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("2026-02-28")).toBe(true);
  });
});

describe("wallClockToInstant", () => {
  it("uses the offset of that day, winter or summer", () => {
    expect(wallClockToInstant("2026-01-15", "10:00", MADRID)?.toISOString()).toBe("2026-01-15T09:00:00.000Z");
    expect(wallClockToInstant("2026-07-15", "10:00", MADRID)?.toISOString()).toBe("2026-07-15T08:00:00.000Z");
  });
  it("refuses a time skipped by the spring clock change", () =>
    expect(wallClockToInstant("2026-03-29", "02:30", MADRID)).toBeNull());
});
