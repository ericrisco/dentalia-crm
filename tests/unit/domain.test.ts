import { describe, expect, it } from "vitest";
import { DAY_PARTS } from "@/lib/domain";

describe("domain", () => {
  it("offers three parts of the day for a call to give a new date, Any last", () => {
    expect(DAY_PARTS).toEqual(["morning", "afternoon", "any"]);
  });
});
