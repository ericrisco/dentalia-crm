"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const PATHS = {
  clinic: "/settings",
  staff: "/settings/staff",
  rooms: "/settings/rooms",
  catalogue: "/settings/catalogue",
  prices: "/settings/prices",
  followUp: "/settings/follow-up",
  intake: "/settings/intake",
  agents: "/settings/agents",
  data: "/settings/data",
};

export function SettingsNav({ items }: { items: (keyof typeof PATHS)[] }) {
  const t = useTranslations("settings");
  const nav = useTranslations("nav");
  const path = usePathname();
  return (
    <nav
      aria-label={nav("settings")}
      className="mb-6 flex gap-1 overflow-x-auto border-b border-border pb-2 xl:sticky xl:top-8 xl:mb-0 xl:flex-col xl:self-start xl:border-0"
    >
      {items.map((key) => (
        <Link
          key={key}
          href={PATHS[key]}
          aria-current={path === PATHS[key] ? "page" : undefined}
          className={cn(
            "flex h-11 shrink-0 items-center rounded-card px-3 whitespace-nowrap hover:bg-active xl:h-10",
            path === PATHS[key] ? "bg-active font-medium" : "text-muted",
          )}
        >
          {t(`nav.${key}`)}
        </Link>
      ))}
    </nav>
  );
}
