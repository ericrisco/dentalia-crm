import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { createTranslator } from "next-intl";
import Link from "next/link";
import { Logo } from "@/components/app/logo";
import { PrintButton } from "@/components/app/print-button";
import { ToothArch } from "@/components/app/tooth-arch";
import { toothStates } from "@/components/app/plan-lines";
import { isLocale, loadMessages } from "@/i18n/messages";
import { type Locale } from "@/lib/domain";
import { fullName, planRef } from "@/lib/format";
import { isPrimaryTooth } from "@/lib/fdi";
import { formatMoney, includedVat, lineTotals } from "@/lib/money";
import { today } from "@/lib/time";
import { orNotFound } from "@/server/action";
import { requirePage } from "@/server/auth/current";
import { auditRead } from "@/server/context";
import { getPlan } from "@/server/modules/plans";

export const metadata: Metadata = { title: "Quote" };

/** The document the patient takes home, in the patient's language rather than the reader's. */
export default async function QuotePage({ params, searchParams }: PageProps<"/quote/[id]">) {
  const ctx = await requirePage("money:read");
  const { id } = await params;
  const search = await searchParams;
  const { plan, version, patient, dentist, presenter } = await orNotFound(
    getPlan(ctx, id, Number(search.version) || undefined),
  );
  const locale: Locale = isLocale(search.lang) ? search.lang : patient.preferredLocale;
  const messages = await loadMessages(locale);
  const t = createTranslator({ locale, messages, namespace: "quote" });
  const units = createTranslator({ locale, messages, namespace: "enums.unit" });
  const p = createTranslator({ locale, messages, namespace: "plans" });
  await auditRead(ctx, {
    action: "quote.printed",
    entity: "plan",
    entityId: id,
    patientId: patient.id,
    changes: { version: version.version },
  });
  const { clinic } = ctx;
  const money = (cents: number) => formatMoney(cents, locale, clinic.currency);
  const date = (day: string | null) =>
    day
      ? new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
          new Date(`${day}T00:00:00Z`),
        )
      : "–";
  const issued = version.presentedAt
    ? today(clinic.timezone, version.presentedAt)
    : today(clinic.timezone, ctx.now());
  const shown =
    version.status === "accepted" ? version.alternatives.filter((a) => a.isActive) : version.alternatives;
  const lines = shown.flatMap((a) => a.phases.flatMap((phase) => phase.lines));
  const hasExempt = lines.some((line) => line.vatRegime === "exempt_health");
  const other: Locale = locale === "en" ? "es-ES" : "en";
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <article lang={locale}>
        <div className="no-print mb-8 flex flex-wrap items-center justify-between gap-3 rounded-card bg-raised px-4 py-3">
          <Link
            href={`/quote/${id}?version=${version.version}&lang=${other}`}
            className="text-accent underline underline-offset-4"
          >
            {t("otherLanguage")}
          </Link>
          <PrintButton label={t("print")} />
        </div>
        <header className="flex flex-wrap justify-between gap-6 border-b-2 border-primary pb-6">
          <div className="flex gap-4">
            <Logo className="size-12" />
            <div>
              <p className="text-xl font-semibold">{clinic.name}</p>
              <p className="text-sm text-muted">
                {clinic.legalName} · {clinic.taxId}
                <br />
                {clinic.address}, {clinic.city}
                <br />
                {clinic.phone} · {clinic.email}
                {clinic.sanitaryRegistry ? (
                  <>
                    <br />
                    {t("registry", { number: clinic.sanitaryRegistry })}
                  </>
                ) : null}
              </p>
            </div>
          </div>
          <div className="sm:text-right">
            <h1 className="text-xl font-semibold">
              {t("title")} {planRef(plan.number)}
              {version.version > 1 ? ` · v${version.version}` : ""}
            </h1>
            <p className="text-sm text-muted">
              {t("issued", { date: date(issued) })}
              <br />
              {t("validUntil", { date: date(version.validUntil) })}
            </p>
            {version.status === "draft" ? (
              <p className="mt-1 font-medium text-negative">{t("draft")}</p>
            ) : null}
          </div>
        </header>
        <dl className="grid grid-cols-1 gap-4 py-6 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-muted">{t("patient")}</dt>
            <dd className="font-medium">{fullName(patient)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">{t("dentist")}</dt>
            <dd className="font-medium">{dentist?.name}</dd>
            {dentist?.licenceNumber ? (
              <dd className="text-sm text-muted">{t("licence", { number: dentist.licenceNumber })}</dd>
            ) : null}
          </div>
          {presenter ? (
            <div>
              <dt className="text-sm text-muted">{t("contact")}</dt>
              <dd className="font-medium">{presenter.name}</dd>
            </div>
          ) : null}
        </dl>
        {shown.map((alternative) => {
          const teeth = Object.keys(toothStates(alternative)).map(Number);
          const { grossCents, discountCents, insurerCents, patientCents, taxableCents } = alternative.totals;
          return (
            <section key={alternative.id} className="mb-10 break-inside-avoid-page">
              <h2 className="mb-1 text-lg font-semibold">
                {shown.length > 1
                  ? `${t("option", { label: alternative.label })}. ${alternative.title}`
                  : alternative.title}
              </h2>
              {shown.length > 1 && alternative.isActive ? (
                <p className="text-sm text-muted">{t("recommended")}</p>
              ) : null}
              {teeth.length > 0 ? (
                <ToothArch
                  highlight={Object.fromEntries(teeth.map((tooth) => [tooth, "pending" as const]))}
                  primary={teeth.some(isPrimaryTooth)}
                  className="mx-auto my-4 w-full max-w-md"
                />
              ) : null}
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={alternative.title}>
                <table className="w-full min-w-[560px] border-collapse">
                  <thead>
                    <tr className="border-b border-control text-left text-sm text-muted">
                      <th scope="col" className="py-2 pr-3 font-normal">
                        {t("treatment")}
                      </th>
                      <th scope="col" className="px-3 py-2 font-normal">
                        {t("where")}
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">
                        {t("quantity")}
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">
                        {t("price")}
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">
                        {t("discount")}
                      </th>
                      <th scope="col" className="py-2 pl-3 text-right font-normal">
                        {t("amount")}
                      </th>
                    </tr>
                  </thead>
                  {alternative.phases.map((phase) => (
                    <tbody key={phase.id}>
                      {alternative.phases.length > 1 ? (
                        <tr>
                          <th scope="rowgroup" colSpan={5} className="pt-4 pb-1 text-left font-semibold">
                            {/^\d+$/.test(phase.name) ? p("phaseNumber", { number: phase.name }) : phase.name}
                          </th>
                          <td className="pt-4 pb-1 text-right font-semibold">{money(phase.totalCents)}</td>
                        </tr>
                      ) : null}
                      {phase.lines.map((line) => (
                        <tr key={line.id} className="border-b border-rule align-top">
                          <td className="py-2 pr-3">
                            {locale === "en" ? line.nameEn : line.nameEs}
                            {line.vatRegime === "standard_21" ? " *" : ""}
                            {version.status === "accepted" && line.decision === "declined" ? (
                              <span className="block text-sm text-muted">{t("notAccepted")}</span>
                            ) : null}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {line.tooth
                              ? `${line.tooth}${line.surfaces.length ? ` ${line.surfaces.join("")}` : ""}`
                              : units(line.unit)}
                          </td>
                          <td className="px-3 py-2 text-right">{line.quantity}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {money(line.unitPriceCents)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {line.discountBps ? `−${money(lineTotals(line).discount)}` : ""}
                          </td>
                          <td className="py-2 pl-3 text-right whitespace-nowrap">
                            {money(line.totalCents + line.insurerCents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
              <dl className="mt-4 ml-auto max-w-xs space-y-1">
                {discountCents > 0 ? (
                  <>
                    <Row label={t("subtotal")} value={money(grossCents)} />
                    <Row label={t("discount")} value={`−${money(discountCents)}`} />
                  </>
                ) : null}
                {insurerCents > 0 ? <Row label={t("insurer")} value={`−${money(insurerCents)}`} /> : null}
                {taxableCents > 0 ? (
                  <Row label={t("vatIncluded")} value={money(includedVat(taxableCents, 21))} />
                ) : null}
                <div className="flex justify-between gap-6 border-t border-control pt-2 text-lg font-semibold">
                  <dt>{t("total")}</dt>
                  <dd>{money(patientCents)}</dd>
                </div>
              </dl>
            </section>
          );
        })}
        <section className="space-y-2 border-t border-border pt-5 text-sm">
          {version.paymentTerms ? (
            <p>
              <strong className="font-semibold">{t("terms")}</strong> {version.paymentTerms}
            </p>
          ) : null}
          {hasExempt ? <p>{t("vatExempt")}</p> : null}
          {lines.some((line) => line.vatRegime === "standard_21") ? <p>{t("vatStandard")}</p> : null}
          <p>{t("rights")}</p>
          <p>{t("notInvoice")}</p>
        </section>
        <section className="mt-10 grid grid-cols-1 gap-10 break-inside-avoid sm:grid-cols-2">
          {[t("signaturePatient"), t("signatureClinic")].map((label) => (
            <div key={label}>
              <div className="h-20 border-b border-control" />
              <p className="mt-1 text-sm text-muted">{label}</p>
            </div>
          ))}
        </section>
      </article>
    </NextIntlClientProvider>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-6 text-muted">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
