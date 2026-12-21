import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { API_SCOPES } from "@/lib/domain";
import { requirePage } from "@/server/auth/current";
import { env } from "@/server/env";
import { grantableScopes, listTokens } from "@/server/modules/tokens";
import { RevokeToken, TokenDialog } from "../dialogs";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings"))("nav.agents") };
}

export default async function AgentsPage() {
  const ctx = await requirePage("tokens:manage");
  const [t, names, format, tokens] = await Promise.all([
    getTranslations("settings"),
    getTranslations("enums.scope"),
    formatters(ctx),
    listTokens(ctx),
  ]);
  const url = `${env().APP_URL}/mcp`;
  const now = ctx.now();
  return (
    <div className="max-w-3xl">
      <PageHeader title={t("nav.agents")} subtitle={t("agentsHint")}>
        <TokenDialog grantable={grantableScopes(ctx)} scopes={API_SCOPES} />
      </PageHeader>
      <div className="space-y-5">
        <Panel title={t("rulesTitle")}>
          <ul className="list-disc space-y-1.5 pl-5">
            {(["clinical", "approve", "audit", "limit"] as const).map((key) => (
              <li key={key}>{t(`rules.${key}`)}</li>
            ))}
          </ul>
        </Panel>
        {tokens.length === 0 ? (
          <EmptyState title={t("tokensNone")}>{t("tokensNoneBody")}</EmptyState>
        ) : (
          <Panel flush title={t("tokens")}>
            <ul className="divide-y divide-rule border-t border-rule">
              {tokens.map((token) => {
                const state = token.revokedAt ? "revoked" : token.expiresAt <= now ? "expired" : "active";
                return (
                  <li key={token.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {token.name}{" "}
                        <code className="ml-1 text-sm font-normal text-muted">{token.prefix}…</code>
                        <Badge tone={state === "active" ? "positive" : "outline"} className="ml-2">
                          {t(`tokenState.${state}`)}
                        </Badge>
                      </p>
                      <p className="text-sm text-muted">
                        {t("tokenOwner", { name: token.owner })} ·{" "}
                        {t("expires", { date: format.date(token.expiresAt) })} ·{" "}
                        {token.lastUsedAt
                          ? t("lastUsed", { date: format.dateTime(token.lastUsedAt) })
                          : t("neverUsed")}
                      </p>
                      <p className="mt-1 text-sm text-muted">
                        {token.scopes.map((scope) => names(scope)).join(". ")}.
                      </p>
                    </div>
                    {state === "active" ? <RevokeToken id={token.id} name={token.name} /> : null}
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}
        <Panel title={t("connectTitle")} description={t("connectHint")}>
          <pre
            className="overflow-x-auto rounded-card bg-raised p-4 text-sm"
            tabIndex={0}
          >{`claude mcp add --transport http dentalia ${url} \\\n  --header "Authorization: Bearer $DENTALIA_TOKEN"`}</pre>
        </Panel>
      </div>
    </div>
  );
}
