import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LinkTabs, Pagination } from "@/components/app/filters";
import { NewTask } from "@/components/app/task-dialog";
import { TaskList } from "@/components/app/task-list";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { formatters } from "@/i18n/format";
import { today } from "@/lib/time";
import { cn, query } from "@/lib/utils";
import { requirePage } from "@/server/auth/current";
import { can } from "@/server/context";
import { listTasks, taskFilters, teamOnlyCount } from "@/server/modules/tasks";
import { staffOptions } from "@/server/modules/users";
import { PAGE_SIZE } from "@/server/validation";
import Link from "next/link";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("nav"))("tasks") };
}

const DUE = ["overdue", "today", "week", "later", "done"] as const;

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const ctx = await requirePage("tasks:read");
  const filters = taskFilters.parse(await searchParams);
  const [t, nav, format, tasks, staff] = await Promise.all([
    getTranslations("tasks"),
    getTranslations("nav"),
    formatters(ctx),
    listTasks(ctx, filters),
    staffOptions(ctx),
  ]);
  const day = today(ctx.clinic.timezone, ctx.now());
  const canWrite = can(ctx, "tasks:write");
  const teamCount = teamOnlyCount(filters, tasks);
  return (
    <>
      <PageHeader title={nav("tasks")} subtitle={t("subtitle")}>
        <div
          role="group"
          aria-label={t("assignee")}
          className="flex rounded-control border border-control p-0.5"
        >
          {(["mine", "all"] as const).map((owner) => (
            <Link
              key={owner}
              href={`/tasks${query({ due: filters.due, owner })}`}
              aria-current={filters.owner === owner ? "true" : undefined}
              className={cn(
                "flex h-10 items-center rounded-[5px] px-4",
                filters.owner === owner ? "bg-active font-medium" : "text-muted hover:text-text",
              )}
            >
              {owner === "mine" ? t("mine") : t("everyone")}
            </Link>
          ))}
        </div>
        {canWrite ? <NewTask staff={staff} me={ctx.actor.userId!} today={day} primary /> : null}
      </PageHeader>
      <LinkTabs
        label={nav("tasks")}
        tabs={DUE.map((due) => ({
          href: `/tasks${query({ due, owner: filters.owner })}`,
          label: t(due),
          count: due === "done" ? undefined : tasks.counts[due],
          active: filters.due === due,
        }))}
      />
      {tasks.rows.length === 0 ? (
        <EmptyState
          title={t(`emptyTitle.${filters.due}`)}
          action={
            teamCount > 0 ? (
              <>
                <p>{t("teamHas", { count: teamCount })}</p>
                <Button asChild>
                  <Link href={`/tasks${query({ due: filters.due, owner: "all" })}`}>{t("seeEveryone")}</Link>
                </Button>
              </>
            ) : undefined
          }
        >
          {t("emptyBody")}
        </EmptyState>
      ) : (
        <Panel flush>
          <TaskList
            rows={tasks.rows}
            format={format}
            today={day}
            canWrite={canWrite}
            money={can(ctx, "money:read")}
          />
          <Pagination
            page={filters.page}
            total={tasks.total}
            pageSize={PAGE_SIZE}
            path="/tasks"
            params={{ due: filters.due, owner: filters.owner }}
          />
        </Panel>
      )}
    </>
  );
}
