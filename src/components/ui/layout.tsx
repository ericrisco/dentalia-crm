import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Title row of a screen: one h1, an optional line about the data, and the actions. */
export function PageHeader({
  title,
  subtitle,
  back,
  badge,
  children,
  titleId,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: ReactNode;
  badge?: ReactNode;
  children?: ReactNode;
  /** Lets a script move focus to the title, for example when the last row of a list goes. */
  titleId?: string;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        {back ? <div className="mb-1 text-sm">{back}</div> : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1
            id={titleId}
            tabIndex={titleId ? -1 : undefined}
            className="first-letter:uppercase text-2xl font-semibold tracking-tight"
          >
            {title}
          </h1>
          {badge}
        </div>
        {subtitle ? <p className="mt-1 text-muted">{subtitle}</p> : null}
      </div>
      {children ? (
        <div className="flex flex-wrap items-center gap-2 max-sm:*:data-[variant=primary]:order-first">
          {children}
        </div>
      ) : null}
    </header>
  );
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  flush,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section className={cn("rounded-card border border-border bg-surface", className)}>
      {title ? (
        <div className={cn("flex items-start justify-between gap-x-4 px-5 pt-4", flush && "pb-3")}>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">{title}</h2>
            {description ? <p className="text-sm text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="-my-1 -mr-2 flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={flush ? "" : "px-5 pt-3 pb-5"}>{children}</div>
    </section>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-card border border-dashed border-control px-5 py-6">
      <div>
        <p className="font-medium">{title}</p>
        {children ? <p className="mt-1 max-w-prose text-muted">{children}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Notice({
  tone = "warning",
  children,
  role,
}: {
  tone?: "warning" | "negative" | "positive" | "neutral";
  children: ReactNode;
  role?: "status" | "alert";
}) {
  const tones = {
    warning: "bg-warning-soft text-warning",
    negative: "bg-negative-soft text-negative",
    positive: "bg-positive-soft text-positive",
    neutral: "bg-raised text-text",
  };
  return (
    <div role={role} className={cn("rounded-card px-4 py-3", tones[tone])}>
      {children}
    </div>
  );
}

/** Label and value rows for facts about one record. */
export function Facts({
  items,
  className,
}: {
  items: [label: ReactNode, value: ReactNode][];
  className?: string;
}) {
  return (
    <dl className={cn("divide-y divide-rule", className)}>
      {items.map(([label, value], index) => (
        <div key={index} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 py-2">
          <dt className="text-muted">{label}</dt>
          <dd className="min-w-0 text-right break-words">{value ?? "–"}</dd>
        </div>
      ))}
    </dl>
  );
}

const TINTS = ["#d8ecee", "#e4e9d2", "#f2e3cf", "#e0e2f0", "#d9ecdc", "#f0dfe3"];

/** Initials on a pale tint that stays the same for the same person. */
export function Avatar({ name, text, size = "md" }: { name: string; text: string; size?: "sm" | "md" }) {
  const hue = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % TINTS.length;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-medium text-text",
        size === "sm" ? "size-7 text-[0.75rem]" : "size-9 text-sm",
      )}
      style={{ backgroundColor: TINTS[hue] }}
    >
      {text}
    </span>
  );
}
