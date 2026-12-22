import Link from "next/link";
import { useTranslations } from "next-intl";
import { type ReactNode } from "react";
import { cn, query } from "@/lib/utils";
import { Button } from "../ui/button";

/** Links that look like tabs. Each tab is a URL, so it can be shared, reloaded and reached with the back button. */
export function LinkTabs({
  label,
  tabs,
}: {
  label: string;
  tabs: { href: string; label: string; count?: number; active: boolean }[];
}) {
  return (
    <nav
      aria-label={label}
      className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-border)]"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          scroll={false}
          aria-current={tab.active ? "page" : undefined}
          className={cn(
            "flex h-11 items-center gap-2 border-b-2 px-3 whitespace-nowrap",
            tab.active ? "border-text font-medium" : "border-transparent text-muted hover:text-text",
          )}
        >
          {tab.label}
          {tab.count !== undefined ? <span className="text-sm text-muted">{tab.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** A GET form: filters live in the URL and work without JavaScript. */
export function FilterBar({
  action,
  keep = {},
  active,
  children,
  clearHref,
}: {
  action: string;
  keep?: Record<string, string | undefined>;
  active: boolean;
  children: ReactNode;
  clearHref: string;
}) {
  const t = useTranslations("common");
  return (
    <form action={action} className="mb-4 flex flex-wrap items-end gap-3">
      {Object.entries(keep).map(([name, value]) =>
        value ? <input key={name} type="hidden" name={name} value={value} /> : null,
      )}
      {children}
      <Button type="submit">{t("filter")}</Button>
      {active ? (
        <Button asChild variant="link" className="h-11 px-2">
          <Link href={clearHref}>{t("clearFilters")}</Link>
        </Button>
      ) : null}
    </form>
  );
}

export function FilterSelect({
  name,
  label,
  value,
  options,
  all,
}: {
  name: string;
  label: string;
  value?: string;
  options: { value: string; label: string }[];
  all: string;
}) {
  return (
    <label className="min-w-40 flex-1 sm:flex-none">
      <span className="mb-1 block text-sm text-muted">{label}</span>
      <select key={value ?? ""} name={name} defaultValue={value ?? ""} className="control pr-8">
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FilterText({
  name,
  label,
  value,
  placeholder,
  type = "search",
}: {
  name: string;
  label: string;
  value?: string;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="min-w-52 flex-1 sm:max-w-xs">
      <span className="mb-1 block text-sm text-muted">{label}</span>
      <input
        key={value ?? ""}
        type={type}
        name={name}
        defaultValue={value ?? ""}
        placeholder={placeholder}
        className="control"
      />
    </label>
  );
}

export function Pagination({
  page,
  total,
  pageSize,
  path,
  params,
}: {
  page: number;
  total: number;
  pageSize: number;
  path: string;
  params: Record<string, string | undefined>;
}) {
  const t = useTranslations("common");
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1) return null;
  const link = (target: number, label: string, enabled: boolean) =>
    enabled ? (
      <Button asChild size="sm">
        <Link href={path + query({ ...params, page: target })}>{label}</Link>
      </Button>
    ) : (
      <Button size="sm" disabled>
        {label}
      </Button>
    );
  return (
    <nav
      aria-label={t("page", { page, pages })}
      className="flex items-center justify-between gap-4 border-t border-rule px-5 py-3"
    >
      <span className="text-sm text-muted">{t("page", { page, pages })}</span>
      <span className="flex gap-2">
        {link(page - 1, t("previous"), page > 1)}
        {link(page + 1, t("next"), page < pages)}
      </span>
    </nav>
  );
}
