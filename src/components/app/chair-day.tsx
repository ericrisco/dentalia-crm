import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { type Formatters } from "@/i18n/format";
import { fullName } from "@/lib/format";
import { minutesOf, timeOf } from "@/lib/time";
import { cn } from "@/lib/utils";
import { type AgendaItem } from "@/server/modules/agenda";
import { Badge } from "../ui/badge";

const TONES = {
  booked: "border border-dashed border-accent bg-surface",
  confirmed: "bg-accent-soft",
  attended: "bg-active text-muted",
  no_show: "bg-negative-soft text-negative line-through",
  cancelled: "",
  late_cancelled: "",
};

export const visitName = (item: AgendaItem) =>
  item.patient ? fullName(item.patient) : (item.lead?.name ?? "");

/** The clinic's day at a glance: one lane per room, from opening to closing, with the current time marked. */
export async function ChairDay({
  items,
  chairs,
  opensAt,
  closesAt,
  timezone,
  now,
  format,
}: {
  items: AgendaItem[];
  chairs: { id: string; name: string; inactive?: boolean }[];
  opensAt: string;
  closesAt: string;
  timezone: string;
  now: Date | null;
  format: Formatters;
}) {
  const t = await getTranslations("enums.appointmentStatus");
  const agenda = await getTranslations("agenda");
  const start = Math.floor(minutesOf(opensAt) / 60) * 60;
  const end = Math.ceil(minutesOf(closesAt) / 60) * 60;
  const percent = (minutes: number) => ((minutes - start) / (end - start)) * 100;
  const hours = Array.from({ length: (end - start) / 60 + 1 }, (_, i) => start + i * 60);
  const nowAt = now ? minutesOf(timeOf(now, timezone)) : null;
  return (
    <div className="hidden px-5 pb-5 md:block">
      <div className="grid grid-cols-[190px_minmax(0,1fr)] gap-x-3">
        <div />
        <div className="relative h-7 text-sm text-muted">
          {hours
            .filter((_, i) => i % 2 === 0)
            .map((m) => (
              <span
                key={m}
                className={cn(
                  "absolute",
                  m === start ? "" : m === end ? "-translate-x-full" : "-translate-x-1/2",
                )}
                style={{ left: `${percent(m)}%` }}
              >
                {String(m / 60).padStart(2, "0")}:00
              </span>
            ))}
        </div>
        {chairs.map((chair) => (
          <div key={chair.id} className="contents">
            <div className="flex min-w-0 items-center gap-2 border-t border-rule py-3.5 text-sm">
              <p className="truncate" title={chair.name}>
                {chair.name}
              </p>
              {chair.inactive ? <Badge tone="outline">{agenda("inactive")}</Badge> : null}
            </div>
            <div className="relative h-13 border-t border-rule">
              {hours.map((m) => (
                <span
                  key={m}
                  aria-hidden
                  className="absolute inset-y-0 w-px bg-rule"
                  style={{ left: `${percent(m)}%` }}
                />
              ))}
              {items
                .filter(
                  (item) => item.chair.id === chair.id && !item.appointment.status.includes("cancelled"),
                )
                .map((item) => {
                  const from = minutesOf(timeOf(item.appointment.startsAt, timezone));
                  const minutes =
                    (item.appointment.endsAt.getTime() - item.appointment.startsAt.getTime()) / 60_000;
                  const name = visitName(item);
                  const label = `${format.time(item.appointment.startsAt)} ${name}, ${t(item.appointment.status)}`;
                  return (
                    <Link
                      key={item.appointment.id}
                      href={`/agenda/${item.appointment.id}`}
                      title={label}
                      aria-label={label}
                      className={cn(
                        "absolute top-1.5 bottom-1.5 flex items-center overflow-hidden rounded-control px-1.5 text-sm whitespace-nowrap hover:ring-2 hover:ring-accent",
                        TONES[item.appointment.status],
                      )}
                      style={{
                        left: `calc(${percent(from)}% + 1px)`,
                        width: `calc(${(minutes / (end - start)) * 100}% - 2px)`,
                      }}
                    >
                      <span className="truncate">
                        {name
                          .split(" ")
                          .slice(0, minutes >= 60 ? 2 : 1)
                          .join(" ")}
                      </span>
                    </Link>
                  );
                })}
              {nowAt !== null && nowAt >= start && nowAt <= end ? (
                <span
                  aria-hidden
                  className="absolute inset-y-0 z-10 w-0.5 bg-negative"
                  style={{ left: `${percent(nowAt)}%` }}
                />
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
