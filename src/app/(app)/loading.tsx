import { getTranslations } from "next-intl/server";

/** Same frame as a loaded screen, with flat bars where the values will be. */
export default async function Loading() {
  const t = await getTranslations("common");
  return (
    <div role="status" aria-label={t("loading")}>
      <div className="mb-2 h-8 w-56 rounded-control bg-active" />
      <div className="mb-8 h-5 w-80 max-w-full rounded-control bg-raised" />
      <div className="space-y-px overflow-hidden rounded-card border border-border">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="flex items-center gap-6 border-t border-rule px-5 py-4 first:border-0">
            <div className="h-5 w-40 rounded-control bg-active" />
            <div className="h-5 flex-1 rounded-control bg-raised" />
            <div className="h-5 w-20 rounded-control bg-raised" />
          </div>
        ))}
      </div>
    </div>
  );
}
