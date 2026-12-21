"use client";

import {
  Bot,
  CalendarDays,
  ChartNoAxesColumn,
  ChevronsUpDown,
  Columns3,
  HeartPulse,
  Inbox,
  Languages,
  ListChecks,
  LogOut,
  Menu as MenuIcon,
  ScrollText,
  Settings,
  Sun,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Dialog } from "radix-ui";
import { type ReactNode, useState } from "react";
import { chooseLocale, logoutAction } from "@/app/(auth)/actions";
import { cn } from "@/lib/utils";
import { Avatar } from "../ui/layout";
import { Menu, MenuItem, MenuSeparator } from "../ui/menu";
import { Logo } from "./logo";
import { PatientSearch } from "./patient-search";

const ICONS = {
  today: Sun,
  leads: Inbox,
  pipeline: Columns3,
  patients: Users,
  agenda: CalendarDays,
  tasks: ListChecks,
  recall: HeartPulse,
  reports: ChartNoAxesColumn,
  drafts: Bot,
  settings: Settings,
  audit: ScrollText,
};
export type NavKey = keyof typeof ICONS;
export interface NavItem {
  key: NavKey;
  href: string;
  count?: number;
}
export interface NavGroup {
  label: "groupDay" | "groupGrowth" | "groupClinic";
  items: NavItem[];
}
interface NavProps {
  clinic: string;
  user: { name: string; role: string; initials: string };
  groups: NavGroup[];
  canSearch: boolean;
}

function NavContent({ clinic, user, groups, canSearch, onNavigate }: NavProps & { onNavigate?: () => void }) {
  const t = useTranslations("nav");
  const path = usePathname();
  const locale = useLocale();
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto px-3 py-5">
      <Link href="/" onClick={onNavigate} className="flex items-center gap-3 px-2">
        <Logo className="size-9 shrink-0" />
        <span className="min-w-0">
          <span className="block leading-tight font-semibold">Dentalia CRM</span>
          <span className="block truncate text-sm leading-tight text-muted">{clinic}</span>
        </span>
      </Link>
      {canSearch ? <PatientSearch onNavigate={onNavigate} /> : null}
      <nav aria-label={t("main")} className="flex-1 space-y-5">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="mb-1 px-3 text-sm text-muted">{t(group.label)}</p>
            <ul className="space-y-0.5">
              {group.items.map(({ key, href, count }) => {
                const Icon = ICONS[key];
                const active = href === "/" ? path === "/" : path.startsWith(href);
                return (
                  <li key={key}>
                    <Link
                      href={href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex h-11 items-center gap-3 rounded-card px-3 hover:bg-active lg:h-10",
                        active && "bg-active font-medium",
                      )}
                    >
                      <Icon className="size-[18px] text-muted" strokeWidth={1.75} aria-hidden />
                      <span className="flex-1">{t(key)}</span>
                      {count ? (
                        <span
                          className="text-sm"
                          aria-label={t(key === "drafts" ? "draftsPending" : "tasksDue", { count })}
                        >
                          {count}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <Menu
        align="start"
        trigger={
          <button
            type="button"
            className="flex items-center gap-3 rounded-card px-2 py-2 text-left hover:bg-active"
          >
            <Avatar name={user.name} text={user.initials} />
            <span className="min-w-0 flex-1">
              <span className="block truncate leading-tight font-medium">{user.name}</span>
              <span className="block truncate text-sm leading-tight text-muted">{user.role}</span>
            </span>
            <ChevronsUpDown className="size-4 text-muted" aria-hidden />
          </button>
        }
      >
        <MenuItem asChild>
          <Link href="/account" onClick={onNavigate}>
            <UserRound aria-hidden /> {t("account")}
          </Link>
        </MenuItem>
        <MenuItem onSelect={() => void chooseLocale(locale === "en" ? "es-ES" : "en")}>
          <Languages aria-hidden /> {locale === "en" ? "Español" : "English"}
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => void logoutAction()}>
          <LogOut aria-hidden /> {t("logout")}
        </MenuItem>
      </Menu>
    </div>
  );
}

/** The frame: sidebar on the tinted ground, the screen on a white sheet. On a phone the sheet is the screen. */
export function Shell({ children, ...nav }: NavProps & { children: ReactNode }) {
  const t = useTranslations("nav");
  const c = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[256px_minmax(0,1fr)]">
      <a
        href="#content"
        className="sr-only z-60 rounded-control bg-primary px-4 py-3 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {c("skipToContent")}
      </a>
      <aside className="sticky top-0 hidden h-dvh lg:block">
        <NavContent {...nav} />
      </aside>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-ground px-2 lg:hidden">
          <Dialog.Trigger
            className="inline-flex size-11 items-center justify-center rounded-control hover:bg-active"
            aria-label={t("menu")}
          >
            <MenuIcon className="size-6" aria-hidden />
          </Dialog.Trigger>
          <Link href="/" className="flex items-center gap-2.5 font-semibold">
            <Logo className="size-7" /> Dentalia CRM
          </Link>
        </header>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-text/40 lg:hidden" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 w-[min(320px,88vw)] bg-ground lg:hidden"
          >
            <Dialog.Title className="sr-only">{t("menu")}</Dialog.Title>
            <Dialog.Close
              className="absolute top-4 right-2 z-10 inline-flex size-11 items-center justify-center rounded-control hover:bg-active"
              aria-label={c("close")}
            >
              <X className="size-5" aria-hidden />
            </Dialog.Close>
            <NavContent {...nav} onNavigate={() => setOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <div className="min-h-[calc(100dvh-3.5rem)] min-w-0 bg-surface lg:my-2 lg:min-h-0 lg:mr-2 lg:rounded-sheet lg:border lg:border-border">
        <main
          id="content"
          tabIndex={-1}
          className="mx-auto max-w-[1320px] px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
