import { getTranslations } from "next-intl/server";
import { toCsv } from "@/lib/csv";
import { fullName } from "@/lib/format";
import { auditRead } from "@/server/context";
import { listRecall, recallFilters } from "@/server/modules/recall";
import { download } from "@/server/route";

export async function GET(request: Request) {
  const filters = recallFilters.parse(Object.fromEntries(new URL(request.url).searchParams));
  return download(async (ctx) => {
    const [t, c, types] = await Promise.all([
      getTranslations("recall"),
      getTranslations("common"),
      getTranslations("enums.recallType"),
    ]);
    const rows = await listRecall(ctx, filters, 5000);
    await auditRead(ctx, {
      action: "recall.exported",
      entity: "recall",
      changes: { ...filters, rows: rows.length },
    });
    return {
      name: `recall-${filters.view}.csv`,
      type: "text/csv",
      body: toCsv(
        [c("name"), c("phone"), c("email"), t("type"), t("due"), t("nextVisit")],
        rows.map(({ patient, recall, nextVisitAt }) => [
          fullName(patient),
          patient.phone,
          patient.email,
          types(recall.type),
          recall.dueOn,
          nextVisitAt,
        ]),
      ),
    };
  });
}
