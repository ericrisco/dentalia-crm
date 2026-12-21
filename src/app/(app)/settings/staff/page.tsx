import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { ActionButton } from "@/components/ui/form";
import { Avatar, PageHeader, Panel } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { initials } from "@/lib/contact";
import { requirePage } from "@/server/auth/current";
import { listInvitations, listUsers } from "@/server/modules/users";
import { revokeInvitationAction, userActiveAction } from "../actions";
import { DeactivateDialog, InviteDialog, RolesDialog } from "../dialogs";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("settings"))("nav.staff") };
}

export default async function StaffPage() {
  const ctx = await requirePage("users:manage");
  const [t, c, roles, format, users, invitations] = await Promise.all([
    getTranslations("settings"),
    getTranslations("common"),
    getTranslations("enums.role"),
    formatters(ctx),
    listUsers(ctx),
    listInvitations(ctx),
  ]);
  const isOwner = ctx.actor.roles.includes("owner");
  return (
    <>
      <PageHeader title={t("nav.staff")} subtitle={t("staffHint")}>
        <InviteDialog isOwner={isOwner} />
      </PageHeader>
      <div className="space-y-5">
        {invitations.length > 0 ? (
          <Panel flush title={t("pendingInvitations")}>
            <ul className="divide-y divide-rule border-t border-rule">
              {invitations.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <span>
                    <span className="block font-medium">{row.name}</span>
                    <span className="block text-sm text-muted">
                      {row.email} · {row.roles.map((role) => roles(role)).join(", ")} ·{" "}
                      {t("expires", { date: format.date(row.expiresAt) })}
                    </span>
                  </span>
                  <ActionButton
                    action={revokeInvitationAction.bind(null, row.id)}
                    size="sm"
                    variant="ghost"
                    success={t("invitationRevoked")}
                  >
                    {t("revoke")}
                  </ActionButton>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <Panel flush>
          <ul className="divide-y divide-rule">
            {users.map((user) => {
              const self = user.id === ctx.actor.userId;
              const locked = user.roles.includes("owner") && !isOwner;
              return (
                <li key={user.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                  <Avatar name={user.name} text={initials(user.name)} />
                  <div className="min-w-52 flex-1">
                    <p className="font-medium">
                      {user.name}{" "}
                      {self ? (
                        <span className="font-normal text-muted">({c("you").toLowerCase()})</span>
                      ) : null}
                      {!user.isActive ? (
                        <Badge tone="outline" className="ml-2">
                          {t("inactive")}
                        </Badge>
                      ) : null}
                    </p>
                    <p className="text-sm text-muted">{user.email}</p>
                  </div>
                  <div className="min-w-52 flex-1">
                    <p>{user.roles.map((role) => roles(role)).join(", ")}</p>
                    <p className="text-sm text-muted">
                      {user.lastSeenAt
                        ? t("lastLogin", { date: format.date(new Date(user.lastSeenAt)) })
                        : t("neverLoggedIn")}
                    </p>
                  </div>
                  {self || locked ? (
                    <div className="hidden sm:block sm:w-56" />
                  ) : (
                    <div className="flex sm:w-56 sm:justify-end">
                      <RolesDialog user={user} isOwner={isOwner} />
                      {user.isActive ? (
                        <DeactivateDialog user={user} />
                      ) : (
                        <ActionButton
                          action={userActiveAction.bind(null, user.id, true)}
                          size="sm"
                          variant="ghost"
                          success={t("activated")}
                        >
                          {t("activate")}
                        </ActionButton>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>
    </>
  );
}
