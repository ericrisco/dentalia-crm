"use client";

import { useLocale } from "next-intl";
import { useTransition } from "react";
import { chooseLocale } from "@/app/(auth)/actions";
import { LOCALES } from "@/lib/domain";
import { cn } from "@/lib/utils";

const NAMES = { en: "English", "es-ES": "Español" };

export function LanguageLinks() {
  const current = useLocale();
  const [pending, start] = useTransition();
  return (
    <div className="flex gap-1">
      {LOCALES.map((locale) => (
        <button
          key={locale}
          type="button"
          lang={locale}
          disabled={pending}
          aria-pressed={locale === current}
          onClick={() => start(() => chooseLocale(locale))}
          className={cn(
            "h-11 rounded-control px-3 hover:bg-active",
            locale === current ? "font-medium" : "text-muted",
          )}
        >
          {NAMES[locale]}
        </button>
      ))}
    </div>
  );
}
