import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";
import { type NavGroup, Shell } from "@/components/app/nav";
import { initials } from "@/lib/contact";
import { requireCtx } from "@/server/auth/current";
import { can } from "@/server/context";
import { pendingDraftCount } from "@/server/modules/drafts";
import { dueTaskCount } from "@/server/modules/tasks";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await requireCtx();
  const [roles, tasks, drafts] = await Promise.all([
    getTranslations("enums.role"),
    dueTaskCount(ctx),
    pendingDraftCount(ctx),
  ]);
  const groups: NavGroup[] = [
    {
      label: "groupDay",
      items: [
        { key: "today", href: "/" },
        ...(can(ctx, "agenda:read") ? [{ key: "agenda" as const, href: "/agenda" }] : []),
        ...(can(ctx, "tasks:read") ? [{ key: "tasks" as const, href: "/tasks", count: tasks }] : []),
        ...(can(ctx, "patients:read") ? [{ key: "patients" as const, href: "/patients" }] : []),
      ],
    },
    {
      label: "groupGrowth",
      items: [
        ...(can(ctx, "leads:read") ? [{ key: "leads" as const, href: "/leads" }] : []),
        ...(can(ctx, "plans:read") && can(ctx, "money:read")
          ? [{ key: "pipeline" as const, href: "/pipeline" }]
          : []),
        ...(can(ctx, "recall:read") ? [{ key: "recall" as const, href: "/recall" }] : []),
        ...(can(ctx, "kpis:read") ? [{ key: "reports" as const, href: "/reports" }] : []),
      ],
    },
    {
      label: "groupClinic",
      items: [
        ...(can(ctx, "drafts:review") ? [{ key: "drafts" as const, href: "/drafts", count: drafts }] : []),
        ...(can(ctx, "catalogue:read") ? [{ key: "settings" as const, href: "/settings" }] : []),
        ...(can(ctx, "audit:read") ? [{ key: "audit" as const, href: "/audit" }] : []),
      ],
    },
  ];
  return (
    <Shell
      clinic={ctx.clinic.name}
      user={{
        name: ctx.actor.name,
        initials: initials(ctx.actor.name),
        role: ctx.actor.roles.map((role) => roles(role)).join(", "),
      }}
      groups={groups.filter((group) => group.items.length > 0)}
      canSearch={can(ctx, "patients:read")}
    >
      {children}
    </Shell>
  );
}
