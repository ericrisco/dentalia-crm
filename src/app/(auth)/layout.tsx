import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";
import { LanguageLinks } from "@/components/app/language-links";
import { Logo } from "@/components/app/logo";
import { ToothArch } from "@/components/app/tooth-arch";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations("auth");
  return (
    <div className="grid grid-cols-1 min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col bg-surface px-6 py-8 sm:px-12">
        <div className="flex items-center gap-3 text-lg font-semibold">
          <Logo /> Dentalia CRM
        </div>
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">{children}</main>
        <LanguageLinks />
      </div>
      <aside className="hidden flex-col justify-center gap-10 px-16 lg:flex">
        <ToothArch
          className="w-full max-w-xl"
          highlight={{ 16: "accepted", 14: "done", 24: "pending", 36: "accepted", 46: "done", 11: "pending" }}
        />
        <div className="max-w-lg">
          <p className="text-2xl font-semibold text-balance">{t("tagline")}</p>
          <p className="mt-3 text-muted">{t("taglineBody")}</p>
        </div>
      </aside>
    </div>
  );
}
