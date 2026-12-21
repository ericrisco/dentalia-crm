import { cn } from "@/lib/utils";
import { isPrimaryTooth, PERMANENT_LOWER, PERMANENT_UPPER, PRIMARY_LOWER, PRIMARY_UPPER } from "@/lib/fdi";

export type ToothState = "pending" | "accepted" | "declined" | "done";

const FILL: Record<ToothState, string> = {
  pending: "var(--accent-soft)",
  accepted: "var(--accent)",
  declined: "var(--active)",
  done: "var(--primary)",
};
/** Crown widths in chart units, from the midline outwards: incisors, canine, premolars, molars. */
const WIDTHS = [25, 21, 23, 23, 23, 32, 31, 28];

/**
 * The teeth of a plan on both arches, seen from the front as a dentist charts them: the patient's right is on
 * the left. Read-only. The same facts are always available as text next to it.
 */
export function ToothArch({
  highlight,
  className,
  label,
  primary,
}: {
  highlight: Record<number, ToothState>;
  className?: string;
  label?: string;
  primary?: boolean;
}) {
  const rows = primary ? [PRIMARY_UPPER, PRIMARY_LOWER] : [PERMANENT_UPPER, PERMANENT_LOWER];
  const gap = 5;
  const half = rows[0]!.length / 2;
  const width = (WIDTHS.slice(0, half).reduce((a, b) => a + b, 0) + gap * half) * 2;
  return (
    <svg
      viewBox={`0 0 ${width} 158`}
      className={cn("block", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <line x1={width / 2} x2={width / 2} y1="8" y2="150" stroke="var(--border)" strokeDasharray="3 4" />
      {rows.map((teeth, row) => {
        let x = gap / 2;
        return teeth.map((tooth, index) => {
          const fromMidline = index < half ? half - 1 - index : index - half;
          const w = WIDTHS[fromMidline]!;
          const left = x;
          x += w + gap;
          // Front teeth sit lower than molars, which draws the curve of the arch.
          const curve = Math.round(16 * (1 - (fromMidline / (half - 1)) ** 2));
          const height = isPrimaryTooth(tooth) ? 30 : fromMidline < 3 ? 40 : 34;
          const y = row === 0 ? 22 + curve : 136 - curve - height;
          const state = highlight[tooth];
          return (
            <g key={tooth}>
              <rect
                x={left}
                y={y}
                width={w}
                height={height}
                rx={fromMidline < 3 ? 8 : 10}
                fill={state ? FILL[state] : "var(--surface)"}
                stroke={state === "pending" ? "var(--accent)" : state ? FILL[state] : "var(--control)"}
                strokeWidth="1.25"
              />
              {state ? (
                <text
                  x={left + w / 2}
                  y={y + height / 2 + 5}
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight="600"
                  fill={state === "accepted" || state === "done" ? "#fff" : "var(--text)"}
                >
                  {tooth}
                </text>
              ) : null}
            </g>
          );
        });
      })}
    </svg>
  );
}
