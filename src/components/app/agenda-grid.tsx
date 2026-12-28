import Link from "next/link";
import { useTranslations } from "next-intl";
import { type Formatters } from "@/i18n/format";
import { minutesOf, timeOf } from "@/lib/time";
import { cn, query } from "@/lib/utils";
import { type AgendaItem } from "@/server/modules/agenda";
import { Badge } from "../ui/badge";
import { visitName } from "./chair-day";
import { VisitStatusBadge } from "./status";

interface Column {
  id: string;
  title: string;
  date: string;
  isToday: boolean;
  chairId?: string;
  professionalId?: string;
  /** A room or professional switched off that still holds visits on this day. */
  inactive?: boolean;
  items: AgendaItem[];
}

const PX_PER_MINUTE = 1.5;
/** Each status has its own mark, so the grid reads without relying on colour alone. */
const TONES = {
  booked: "border-dashed border-accent bg-surface",
  confirmed: "border-accent-soft bg-accent-soft",
  attended: "border-active bg-active",
  no_show: "border-negative bg-negative-soft line-through",
  cancelled: "",
  late_cancelled: "",
};

/** Day or week as columns against a clock. On a phone it becomes one list per column. */
export function AgendaGrid({
  columns,
  opensAt,
  closesAt,
  timezone,
  now,
  format,
  canBook,
}: {
  columns: Column[];
  opensAt: string;
  closesAt: string;
  timezone: string;
  now: Date;
  format: Formatters;
  canBook: boolean;
}) {
  const t = useTranslations("agenda");
  const statuses = useTranslations("enums.appointmentStatus");
  const types = useTranslations("enums.appointmentType");
  const start = Math.floor(minutesOf(opensAt) / 60) * 60;
  const end = Math.ceil(minutesOf(closesAt) / 60) * 60;
  const height = (end - start) * PX_PER_MINUTE;
  const hours = Array.from({ length: (end - start) / 60 }, (_, i) => start + i * 60);
  const top = (minutes: number) => (minutes - start) * PX_PER_MINUTE;
  const nowAt = minutesOf(timeOf(now, timezone));
  const reason = (item: AgendaItem) =>
    item.procedure ? format.procedure(item.procedure) : types(item.appointment.type);
  const clock = (minutes: number) =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return (
    <>
      <div
        className="hidden overflow-x-auto rounded-card border border-border md:block"
        role="region"
        aria-label={t("grid")}
        tabIndex={0}
      >
        <div
          className="grid grid-cols-1"
          style={{ gridTemplateColumns: `64px repeat(${columns.length}, minmax(170px, 1fr))` }}
        >
          <div className="border-b border-border" />
          {columns.map((column) => (
            <div
              key={column.id}
              className={cn(
                "border-b border-l border-border px-3 py-2.5",
                column.isToday &&
                  columns.length === 6 &&
                  columns[0]!.date !== columns[1]!.date &&
                  "bg-accent-soft",
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <p className="truncate font-medium first-letter:uppercase" title={column.title}>
                  {column.title}
                </p>
                {column.inactive ? <Badge tone="outline">{t("inactive")}</Badge> : null}
              </div>
              <p className="text-sm text-muted">{t("count", { count: column.items.length })}</p>
            </div>
          ))}
          <div className="relative" style={{ height }}>
            {hours.map((m) => (
              <span
                key={m}
                className={cn("absolute right-2 text-sm text-muted", m !== start && "-translate-y-1/2")}
                style={{ top: top(m) }}
              >
                {clock(m)}
              </span>
            ))}
          </div>
          {columns.map((column) => (
            <div key={column.id} className="relative border-l border-border" style={{ height }}>
              {hours.flatMap((m) =>
                [m, m + 30].map((slot) =>
                  canBook ? (
                    <Link
                      key={slot}
                      href={`/agenda/new${query({ date: column.date, time: clock(slot), chair: column.chairId, professional: column.professionalId })}`}
                      tabIndex={-1}
                      aria-hidden
                      className={cn(
                        "group absolute inset-x-0 flex items-center justify-center text-sm text-transparent hover:bg-raised hover:text-accent",
                        slot % 60 === 0 ? "border-t border-rule" : "border-t border-dashed border-rule/70",
                      )}
                      style={{ top: top(slot), height: 30 * PX_PER_MINUTE }}
                    >
                      + {clock(slot)}
                    </Link>
                  ) : (
                    <span
                      key={slot}
                      aria-hidden
                      className="absolute inset-x-0 border-t border-rule"
                      style={{ top: top(slot) }}
                    />
                  ),
                ),
              )}
              {column.items.map((item) => {
                const from = minutesOf(timeOf(item.appointment.startsAt, timezone));
                const minutes =
                  (item.appointment.endsAt.getTime() - item.appointment.startsAt.getTime()) / 60_000;
                const lane = laneOf(item, column.items);
                return (
                  <Link
                    key={item.appointment.id}
                    href={`/agenda/${item.appointment.id}`}
                    className={cn(
                      "absolute z-10 overflow-hidden rounded-control border px-2 py-1 text-sm leading-snug hover:ring-2 hover:ring-accent",
                      TONES[item.appointment.status],
                    )}
                    style={{
                      top: top(from) + 1,
                      height: minutes * PX_PER_MINUTE - 2,
                      left: `calc(${(lane.index / lane.count) * 100}% + 3px)`,
                      width: `calc(${100 / lane.count}% - 6px)`,
                    }}
                  >
                    <span className="block truncate font-medium">
                      {format.time(item.appointment.startsAt)} {visitName(item)}
                    </span>
                    {minutes > 30 ? <span className="block truncate text-muted">{reason(item)}</span> : null}
                    {minutes >= 60 ? (
                      <span className="block truncate text-muted">
                        {column.chairId ? item.professional.name : item.chair.name}
                      </span>
                    ) : null}
                    <span className="sr-only">{statuses(item.appointment.status)}</span>
                  </Link>
                );
              })}
              {column.isToday && nowAt >= start && nowAt <= end ? (
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-negative"
                  style={{ top: top(nowAt) }}
                />
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <ul className="mt-3 hidden flex-wrap gap-x-5 gap-y-1 text-sm text-muted md:flex">
        {(["booked", "confirmed", "attended", "no_show"] as const).map((status) => (
          <li key={status} className="flex items-center gap-2">
            <span aria-hidden className={cn("h-4 w-6 rounded border", TONES[status])} /> {statuses(status)}
          </li>
        ))}
      </ul>
      <div className="space-y-6 md:hidden">
        {columns.map((column) => (
          <section key={column.id}>
            <h2 className="mb-1 flex items-center gap-2 font-semibold">
              <span className="inline-block first-letter:uppercase">{column.title}</span>
              {column.inactive ? <Badge tone="outline">{t("inactive")}</Badge> : null}
            </h2>
            {column.items.length === 0 ? <p className="text-muted">{t("free")}</p> : null}
            <ul className="divide-y divide-rule rounded-card border border-border empty:hidden">
              {column.items.map((item) => (
                <li key={item.appointment.id}>
                  <Link href={`/agenda/${item.appointment.id}`} className="flex items-center gap-3 px-4 py-3">
                    <span className="w-13 font-medium">{format.time(item.appointment.startsAt)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{visitName(item)}</span>
                      <span className="block truncate text-sm text-muted">{reason(item)}</span>
                    </span>
                    <VisitStatusBadge status={item.appointment.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

/** Splits the column when visits of different rooms or professionals share the same time, as in the week view. */
function laneOf(item: AgendaItem, all: AgendaItem[]): { index: number; count: number } {
  const sorted = [...all].sort(
    (a, b) =>
      a.appointment.startsAt.getTime() - b.appointment.startsAt.getTime() ||
      a.appointment.id.localeCompare(b.appointment.id),
  );
  const lanes: number[] = [];
  const placed = new Map<string, number>();
  let cluster: string[] = [];
  let clusterEnd = 0;
  let result = { index: 0, count: 1 };
  const close = () => {
    if (cluster.includes(item.appointment.id))
      result = { index: placed.get(item.appointment.id) ?? 0, count: lanes.length };
    lanes.length = 0;
    cluster = [];
  };
  for (const { appointment } of sorted) {
    const from = appointment.startsAt.getTime();
    if (from >= clusterEnd) close();
    let lane = lanes.findIndex((end) => end <= from);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = appointment.endsAt.getTime();
    placed.set(appointment.id, lane);
    cluster.push(appointment.id);
    clusterEnd = Math.max(cluster.length === 1 ? 0 : clusterEnd, appointment.endsAt.getTime());
  }
  close();
  return result;
}
