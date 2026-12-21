import { type Locale, LOCALES } from "@/lib/domain";
import type en from "@messages/en.json";

export type Messages = typeof en;

export async function loadMessages(locale: Locale): Promise<Messages> {
  return locale === "es-ES"
    ? (await import("@messages/es-ES.json")).default
    : (await import("@messages/en.json")).default;
}

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value);
}

/** Best match for an Accept-Language header. */
export function negotiateLocale(header: string | null): Locale {
  const wanted = (header ?? "").split(",").map((part) => part.trim().slice(0, 2).toLowerCase());
  return wanted.find((lang) => lang === "es" || lang === "en") === "en" ? "en" : "es-ES";
}
