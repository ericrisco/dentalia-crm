import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { BackLink } from "@/components/app/back-link";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { formatters } from "@/i18n/format";
import { type Role } from "@/lib/domain";
import { notFound } from "next/navigation";
import { requirePage } from "@/server/auth/current";
import { patientAccessReport } from "@/server/modules/records";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("audit"))("reportTitle") };
}

export default async function PatientAccessPage({ params }: PageProps<"/audit/patient/[id]">) {
  const ctx = await requirePage("audit:read");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [t, nav, c, roles, format, rows] = await Promise.all([
    getTranslations("audit"),
    getTranslations("nav"),
    getTranslations("common"),
    getTranslations("enums.role"),
    formatters(ctx),
    patientAccessReport(ctx, id),
  ]);
  return (
    <>
      <PageHeader
        title={t("reportTitle")}
        subtitle={t("reportHint")}
        back={<BackLink href="/audit" label={nav("audit")} />}
      >
        <Button asChild>
          <Link href={`/audit?patient=${id}`}>{t("everyEntry")}</Link>
        </Button>
      </PageHeader>
      {rows.length === 0 ? (
        <EmptyState title={t("reportEmpty")}>{t("emptyBody")}</EmptyState>
      ) : (
        <Panel flush>
          <Table label={t("reportTitle")}>
            <thead>
              <tr>
                <Th>{t("person")}</Th>
                <Th>{t("role")}</Th>
                <Th className="text-right">{t("reads")}</Th>
                <Th className="text-right">{t("writes")}</Th>
                <Th className="text-right">{t("first")}</Th>
                <Th className="text-right">{t("last")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Tr key={`${row.actor}${row.actorType}`}>
                  <Td>
                    {row.actor ?? c("system")}
                    {row.actorType === "agent" ? ` (${c("agent")})` : ""}
                  </Td>
                  <Td>{row.roles?.map((role) => roles(role as Role)).join(", ") ?? "–"}</Td>
                  <Td className="text-right">{row.reads}</Td>
                  <Td className="text-right">{row.writes}</Td>
                  <Td className="text-right whitespace-nowrap">{format.dateTime(new Date(row.firstAt))}</Td>
                  <Td className="text-right whitespace-nowrap">{format.dateTime(new Date(row.lastAt))}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}
    </>
  );
}
