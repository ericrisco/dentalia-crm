"use server";

import { getLocale } from "next-intl/server";
import { type AcceptAlternative } from "@/components/app/plan-dialogs";
import { requireCtx } from "@/server/auth/current";
import { authorize } from "@/server/context";
import { AppError } from "@/server/errors";
import { getPlan } from "@/server/modules/plans";

/** What the acceptance dialog needs, loaded only when someone drops a card on "Accepted". */
export async function loadAcceptAction(planId: string): Promise<AcceptAlternative[] | null> {
  try {
    const ctx = await requireCtx();
    authorize(ctx, "money:read");
    const [{ version }, locale] = await Promise.all([getPlan(ctx, planId), getLocale()]);
    if (version.status !== "presented") return null;
    return version.alternatives.map((alternative) => ({
      id: alternative.id,
      label: alternative.label,
      title: alternative.title,
      isActive: alternative.isActive,
      lines: alternative.phases
        .flatMap((phase) => phase.lines)
        .map((line) => ({
          id: line.id,
          name: `${locale === "en" ? line.nameEn : line.nameEs}${line.tooth ? ` (${line.tooth})` : ""}`,
          cents: line.totalCents,
        })),
    }));
  } catch (error) {
    if (error instanceof AppError) return null;
    throw error;
  }
}
