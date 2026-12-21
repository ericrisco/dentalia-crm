import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";

export default async function Screen() {
  const t = await getTranslations("errorPages");
  return (
    <div className="mx-auto max-w-prose px-6 py-24">
      <h1 className="text-2xl font-semibold">{t("notFoundTitle")}</h1>
      <p className="mt-2 mb-6 text-muted">{t("notFoundBody")}</p>
      <Button asChild variant="primary">
        <Link href="/">{t("goHome")}</Link>
      </Button>
    </div>
  );
}
