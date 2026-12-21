import { cn } from "@/lib/utils";

/** Presented against accepted, month by month. One hue: the pale bar is what was offered, the full one what was accepted. */
export function AcceptanceChart({
  data,
  format,
  monthLabel,
  labels,
}: {
  data: { month: string; presentedCents: number; acceptedCents: number }[];
  format: (cents: number) => string;
  monthLabel: (month: string) => string;
  labels: { presented: string; accepted: string; summary: string };
}) {
  const top = niceCeiling(Math.max(1, ...data.map((row) => row.presentedCents)));
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <figure>
      <figcaption className="mb-4 flex gap-5 text-sm text-muted">
        <span className="flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-[3px] bg-chart-2" /> {labels.presented}
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-[3px] bg-chart-1" /> {labels.accepted}
        </span>
      </figcaption>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3" aria-hidden>
        <div className="relative h-56 w-16 text-right text-sm text-muted">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2"
              style={{ bottom: `${tick * 100}%` }}
            >
              {format(top * tick)}
            </span>
          ))}
        </div>
        <div className="relative h-56">
          {ticks.map((tick) => (
            <span
              key={tick}
              className={cn("absolute inset-x-0 h-px", tick === 0 ? "bg-control" : "bg-rule")}
              style={{ bottom: `${tick * 100}%` }}
            />
          ))}
          <div className="absolute inset-0 flex items-end justify-around">
            {data.map((row) => (
              <div
                key={row.month}
                className="flex h-full items-end gap-1"
                title={`${monthLabel(row.month)}: ${labels.presented} ${format(row.presentedCents)}, ${labels.accepted} ${format(row.acceptedCents)}`}
              >
                <span
                  className="w-5 rounded-t-[3px] bg-chart-2 sm:w-8"
                  style={{ height: `${(row.presentedCents / top) * 100}%` }}
                />
                <span
                  className="w-5 rounded-t-[3px] bg-chart-1 sm:w-8"
                  style={{ height: `${(row.acceptedCents / top) * 100}%` }}
                />
              </div>
            ))}
          </div>
        </div>
        <span />
        <div className="mt-2 flex justify-around text-sm text-muted">
          {data.map((row) => (
            <span key={row.month}>{monthLabel(row.month)}</span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>{labels.summary}</caption>
        <tbody>
          {data.map((row) => (
            <tr key={row.month}>
              <th scope="row">{monthLabel(row.month)}</th>
              <td>{`${labels.presented} ${format(row.presentedCents)}`}</td>
              <td>{`${labels.accepted} ${format(row.acceptedCents)}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Smallest round value of the 1, 2, 4, 5, 8 family that is not below the maximum. */
function niceCeiling(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 5, 8, 10].find((n) => n * power >= value) ?? 10;
  return step * power;
}

/** One value per row as a bar, largest first by whoever sorts it. */
export function BarList({
  rows,
}: {
  rows: { key: string; label: string; value: number; text: string; detail?: string }[];
}) {
  const top = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.key}>
          <p className="mb-1 flex items-baseline justify-between gap-4">
            <span className="min-w-0 truncate">{row.label}</span>
            <span className="whitespace-nowrap">
              {row.text}
              {row.detail ? <span className="ml-2 text-sm text-muted">{row.detail}</span> : null}
            </span>
          </p>
          <div className="h-2 rounded-full bg-raised">
            <div
              className="h-full rounded-full bg-chart-1"
              style={{ width: `${(row.value / top) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
