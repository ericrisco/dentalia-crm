import { describe, expect, it } from "vitest";
import { checkAnatomy, isFdiTooth, surfacesOf } from "@/lib/fdi";

describe("FDI teeth (ISO 3950)", () => {
  it("accepts exactly the 32 permanent and 20 primary teeth", () => {
    const valid = Array.from({ length: 100 }, (_, n) => n).filter(isFdiTooth);
    expect(valid).toHaveLength(52);
    expect([11, 18, 48, 51, 85].every(isFdiTooth)).toBe(true);
    expect([0, 10, 19, 49, 56, 86, 91, 11.5].some(isFdiTooth)).toBe(false);
  });
  it("knows which surfaces a tooth has", () => {
    expect(surfacesOf(11)).toEqual(["M", "I", "D", "V", "P"]);
    expect(surfacesOf(46)).toEqual(["M", "O", "D", "V", "L"]);
  });
});

describe("checkAnatomy", () => {
  it.each([
    ["tooth", null, [], "tooth_required"],
    ["tooth", 19, [], "tooth_invalid"],
    ["surface", 16, [], "surface_required"],
    ["surface", 16, ["L"], "surface_invalid"],
    ["surface", 16, ["M", "O"], null],
    ["mouth", 16, [], "tooth_not_applicable"],
    ["mouth", null, [], null],
  ] as const)("%s, tooth %s, surfaces %j → %s", (unit, tooth, surfaces, problem) =>
    expect(checkAnatomy(unit, tooth, [...surfaces])).toBe(problem),
  );
});
