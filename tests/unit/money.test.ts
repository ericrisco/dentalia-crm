import { describe, expect, it } from "vitest";
import { amountInput, formatMoney, includedVat, lineTotals, parseAmount, valueBand } from "@/lib/money";

describe("parseAmount", () => {
  it.each([
    ["1234", 123400],
    ["1.234,56", 123456],
    ["1,234.56", 123456],
    ["1234,5", 123450],
    ["0", 0],
    [" 80 € ", 8000],
    ["1.850", 185000],
  ])("reads %s", (input, cents) => expect(parseAmount(input)).toBe(cents));

  it.each(["", "abc", "-5", "12,", "1e5", "€"])("refuses %j", (input) =>
    expect(parseAmount(input)).toBeNull(),
  );
});

describe("amountInput", () => {
  it("writes what parseAmount reads back, in both languages", () => {
    expect(amountInput(123_456, "en")).toBe("1234.56");
    expect(amountInput(123_456, "es-ES")).toBe("1234,56");
    for (const locale of ["en", "es-ES"]) expect(parseAmount(amountInput(8_005, locale))).toBe(8_005);
  });
});

describe("lineTotals", () => {
  it("applies the discount before the insurer's part", () => {
    expect(
      lineTotals({ unitPriceCents: 10_000, quantity: 3, discountBps: 1000, insurerCents: 5000 }),
    ).toEqual({ gross: 30_000, discount: 3000, net: 27_000, patient: 22_000 });
  });
  it("rounds half a cent to the nearest cent, never to a fraction", () => {
    const { patient } = lineTotals({ unitPriceCents: 3333, quantity: 1, discountBps: 1250, insurerCents: 0 });
    expect(Number.isInteger(patient)).toBe(true);
    expect(patient).toBe(2916);
  });
});

describe("valueBand", () => {
  it.each([
    [29_999, "under_300"],
    [30_000, "from_300"],
    [149_999, "from_300"],
    [150_000, "from_1500"],
    [500_000, "over_5000"],
  ])("puts %i cents in %s", (cents, band) => expect(valueBand(cents)).toBe(band));
});

it("extracts the VAT contained in a price", () => expect(includedVat(12_100, 21)).toBe(2100));

it("formats money for each language", () => {
  expect(formatMoney(123_456, "en")).toBe("€1,234.56");
  expect(formatMoney(185_000, "es-ES").replace(/\s/g, " ")).toBe("1.850 €");
});
