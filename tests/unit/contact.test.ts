import { describe, expect, it } from "vitest";
import { initials, maskEmail, maskPhone, normalizePhone } from "@/lib/contact";
import { toCsv } from "@/lib/csv";

describe("normalizePhone", () => {
  it.each(["612 34 56 78", "+34 612 345 678", "0034612345678", "(+34) 612-345-678"])(
    "gives %s one form",
    (input) => expect(normalizePhone(input)).toBe("34612345678"),
  );
  it("keeps other countries", () => expect(normalizePhone("+44 20 7946 0018")).toBe("442079460018"));
  it("ignores what is not a phone", () => expect(normalizePhone("123")).toBeNull());
});

it("masks contact data for agents", () => {
  expect(maskPhone("+34 612 345 678")).toBe("••• ••• 678");
  expect(maskEmail("lucia@example.com")).toBe("l•••@example.com");
});

it("skips titles in initials", () => expect(initials("Dr. Javier Montes")).toBe("JM"));

describe("toCsv", () => {
  it("quotes separators and quotes", () =>
    expect(toCsv(["a"], [['x "y", z']])).toBe('\uFEFFa\r\n"x ""y"", z"\r\n'));
  it("defuses spreadsheet formulas", () =>
    expect(toCsv(["a"], [["=HYPERLINK(1)"]])).toContain("'=HYPERLINK(1)"));
});
