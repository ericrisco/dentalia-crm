import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { type Day, daysBetween, today } from "@/lib/time";
import { formatMoney } from "@/lib/money";
import { type Ctx } from "@/server/context";

/** Locale-aware formatting for server components. Instants are shown in the clinic's time zone. */
export async function formatters(ctx: Ctx) {
  const [locale, format, t] = await Promise.all([getLocale(), getFormatter(), getTranslations("common")]);
  const now = ctx.now();
  const day = (value: Day | null, style: "short" | "medium" | "long" | "month" = "medium") => {
    if (!value) return "–";
    const date = new Date(`${value}T00:00:00Z`);
    if (style === "month") return format.dateTime(date, { month: "long", year: "numeric", timeZone: "UTC" });
    if (style === "short") return format.dateTime(date, { day: "numeric", month: "short", timeZone: "UTC" });
    if (style === "long")
      return format.dateTime(date, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    return format.dateTime(date, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  };
  const time = (at: Date) => format.dateTime(at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return {
    locale,
    money: (cents: number) => formatMoney(cents, locale, ctx.clinic.currency),
    percent: (rate: number | null) =>
      rate === null ? "–" : format.number(rate, { style: "percent", maximumFractionDigits: 0 }),
    number: (value: number) => format.number(value),
    day,
    time,
    date: (at: Date | null) =>
      at ? format.dateTime(at, { day: "numeric", month: "short", year: "numeric" }) : "–",
    dateTime: (at: Date | null) =>
      at ? `${format.dateTime(at, { day: "numeric", month: "short", year: "numeric" })}, ${time(at)}` : "–",
    /** "Today", "Tomorrow", "Yesterday" or the date. */
    relativeDay: (value: Day | null) => {
      if (!value) return "–";
      const distance = daysBetween(today(ctx.clinic.timezone, now), value);
      if (distance === 0) return t("today");
      if (distance === 1) return t("tomorrow");
      if (distance === -1) return t("yesterday");
      return day(value, Math.abs(distance) < 300 ? "short" : "medium");
    },
    /** How long something has been waiting, in the largest useful unit. */
    waited: (since: Date) => {
      const minutes = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000));
      if (minutes < 60) return t("minutes", { count: minutes });
      if (minutes < 48 * 60) return t("hours", { count: Math.floor(minutes / 60) });
      return t("days", { count: Math.floor(minutes / 1440) });
    },
    /** A procedure's name in the reader's language. */
    procedure: (row: { nameEn: string; nameEs: string }) => (locale === "en" ? row.nameEn : row.nameEs),
  };
}
export type Formatters = Awaited<ReturnType<typeof formatters>>;
