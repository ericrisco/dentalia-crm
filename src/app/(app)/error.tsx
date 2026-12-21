"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export default function ErrorScreen({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errorPages");
  return (
    <div role="alert" className="max-w-prose py-10">
      <h1 className="text-2xl font-semibold">{t("unexpectedTitle")}</h1>
      <p className="mt-2 mb-6 text-muted">{t("unexpectedBody")}</p>
      <Button variant="primary" onClick={reset}>
        {t("retry")}
      </Button>
      {error.digest ? (
        <p className="mt-6 text-sm text-muted">{t("reference", { digest: error.digest })}</p>
      ) : null}
    </div>
  );
}
