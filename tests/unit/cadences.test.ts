import { describe, expect, it } from "vitest";
import { stepDueOn } from "@/server/modules/cadences";

// Thursday.
const START = "2026-01-15";

describe("follow-up step dates", () => {
  it("moves a step that lands on a weekend to the following Monday", () => {
    expect(stepDueOn(START, 2, true)).toBe("2026-01-19");
    expect(stepDueOn(START, 3, true)).toBe("2026-01-19");
  });

  it("keeps a step that lands on a weekday", () => {
    expect(stepDueOn(START, 1, true)).toBe("2026-01-16");
    expect(stepDueOn(START, 4, true)).toBe("2026-01-19");
  });

  it("keeps weekend dates when the clinic works weekends", () => {
    expect(stepDueOn(START, 2, false)).toBe("2026-01-17");
    expect(stepDueOn(START, 3, false)).toBe("2026-01-18");
  });
});
