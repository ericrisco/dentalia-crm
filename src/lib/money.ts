import { type ValueBand } from "./domain";

/** Money is always integer cents. */
export type Cents = number;

/** Band limits in cents: under 300 €, 300 € to under 1,500 €, 1,500 € to under 5,000 €, and 5,000 € or more. */
export const BAND_LIMITS = [30_000, 150_000, 500_000] as const;

export function valueBand(cents: Cents): ValueBand {
  if (cents < BAND_LIMITS[0]) return "under_300";
  if (cents < BAND_LIMITS[1]) return "from_300";
  if (cents < BAND_LIMITS[2]) return "from_1500";
  return "over_5000";
}

export function lineTotals(line: {
  unitPriceCents: Cents;
  quantity: number;
  discountBps: number;
  insurerCents: Cents;
}) {
  const gross = line.unitPriceCents * line.quantity;
  const discount = Math.round((gross * line.discountBps) / 10_000);
  const net = gross - discount;
  return { gross, discount, net, patient: Math.max(0, net - line.insurerCents) };
}

/** VAT contained in a tax-inclusive price. Prices shown to a patient always include tax. */
export function includedVat(cents: Cents, ratePercent: number): Cents {
  return Math.round((cents * ratePercent) / (100 + ratePercent));
}

/**
 * Reads what a person types into an amount field: "1.234,56", "1,234.56", "1234.5" or "1234".
 * Returns null when it is not a plain non-negative amount with at most two decimals.
 */
export function parseAmount(input: string): Cents | null {
  const text = input.replace(/[\s€]/g, "");
  if (!/^\d[\d.,]*$/.test(text)) return null;
  const lastSeparator = Math.max(text.lastIndexOf("."), text.lastIndexOf(","));
  const decimals = lastSeparator === -1 ? "" : text.slice(lastSeparator + 1);
  const hasDecimals = lastSeparator !== -1 && decimals.length <= 2;
  const whole = (hasDecimals ? text.slice(0, lastSeparator) : text).replace(/[.,]/g, "");
  if (hasDecimals && decimals.length === 0) return null;
  const cents = Number(whole) * 100 + (hasDecimals ? Number(decimals.padEnd(2, "0")) : 0);
  return Number.isSafeInteger(cents) && cents <= 100_000_000 ? cents : null;
}

/** Cents as an input value: 123456 → "1234.56" in English and "1234,56" in Spanish. `parseAmount` reads both. */
export function amountInput(cents: Cents, locale: string): string {
  const text = (cents / 100).toFixed(2);
  return locale === "en" ? text : text.replace(".", ",");
}

export function formatMoney(cents: Cents, locale: string, currency = "EUR"): string {
  const digits = cents % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: 2,
    // Spanish omits the separator in four-digit numbers by default; a price column needs it.
    useGrouping: "always",
  } as Intl.NumberFormatOptions).format(cents / 100);
}
