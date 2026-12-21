import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";
import { SettingsNav } from "./settings-nav";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const ctx = await requirePage("catalogue:read");
  const nav = await getTranslations("nav");
  const manage = can(ctx, "settings:manage");
  const keys = [
    ...(manage ? (["clinic", "staff", "rooms"] as const) : []),
    ...(["catalogue", ...(can(ctx, "money:read") ? (["prices"] as const) : [])] as const),
    ...(manage ? (["followUp", "intake", "agents"] as const) : []),
    ...(can(ctx, "clinic:export") ? (["data"] as const) : []),
  ];
  return (
    <>
      <p className="mb-3 text-sm text-muted">{nav("settings")}</p>
      <div className="gap-10 xl:grid xl:grid-cols-[200px_minmax(0,1fr)]">
        <SettingsNav items={keys} />
        <div className="min-w-0">{children}</div>
      </div>
    </>
  );
}
