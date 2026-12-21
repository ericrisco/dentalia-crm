"use server";

import { getFormatter } from "next-intl/server";
import { fullName } from "@/lib/format";
import { requireCtx } from "@/server/auth/current";
import { searchPatients } from "@/server/modules/patients";

export async function searchPatientsAction(q: string) {
  const ctx = await requireCtx();
  const [rows, format] = await Promise.all([searchPatients(ctx, String(q).slice(0, 100)), getFormatter()]);
  return rows.map((row) => ({
    id: row.id,
    name: fullName(row),
    detail: [
      row.phone,
      row.birthDate
        ? format.dateTime(new Date(`${row.birthDate}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" })
        : null,
    ]
      .filter(Boolean)
      .join(" · "),
  }));
}
