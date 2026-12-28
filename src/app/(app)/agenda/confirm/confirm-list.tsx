"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef } from "react";
import { ActionButton } from "@/components/ui/form";
import { Panel } from "@/components/ui/layout";
import { type FormState } from "@/lib/form-state";
import { visitStatusAction } from "../actions";

export interface ConfirmRow {
  id: string;
  time: string;
  name: string;
  /** The patient or lead file, when this person may open it. */
  href: string | null;
  phone: string | null;
  tel: string | null;
  professional: string;
  room: string;
  /** Preferred channel, for patients only. */
  channel: string | null;
}

/**
 * Booked visits of one day, to phone and confirm. When a row leaves, focus goes to the row that takes its place,
 * or to the page title when no row follows: the browser would drop it on the body.
 */
export function ConfirmList({
  rows,
  canWrite,
  empty,
  titleId,
}: {
  rows: ConfirmRow[];
  canWrite: boolean;
  empty: ReactNode;
  /** The page title, which takes focus when the last row goes. */
  titleId: string;
}) {
  const t = useTranslations("agenda.confirmList");
  const actions = useTranslations("agenda.actions");
  const router = useRouter();
  const list = useRef<HTMLUListElement>(null);
  const pressed = useRef<{ id: string; index: number } | null>(null);
  useEffect(() => {
    const last = pressed.current;
    pressed.current = null;
    if (!last || rows.some((row) => row.id === last.id)) return;
    const next = list.current?.children[last.index]?.querySelector<HTMLElement>("a[href], button:enabled");
    (next ?? document.getElementById(titleId))?.focus();
  }, [rows, titleId]);

  if (rows.length === 0) return empty;
  const button = (row: ConfirmRow, index: number, status: "confirmed" | "cancelled") => (
    <ActionButton
      action={async (state: FormState, data: FormData) => {
        const result = await visitStatusAction(row.id, state, data);
        // Someone else changed the visit meanwhile: show the list as it is now.
        if (result.status === "error") router.refresh();
        return result;
      }}
      hidden={{ status }}
      success={t(status)}
      variant={status === "confirmed" ? "primary" : "ghost"}
      className="flex-1 md:flex-none"
      aria-label={t(status === "confirmed" ? "confirmLabel" : "cancelLabel", { name: row.name })}
      onClick={() => {
        pressed.current = { id: row.id, index };
      }}
    >
      {actions(status)}
    </ActionButton>
  );
  return (
    <Panel flush>
      <ul ref={list} aria-labelledby={titleId} className="divide-y divide-rule">
        {rows.map((row, index) => (
          <li
            key={row.id}
            className="grid grid-cols-1 items-center gap-x-5 gap-y-2 px-5 py-3 md:grid-cols-[4rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
          >
            <span className="font-medium">{row.time}</span>
            <div className="min-w-0">
              {row.href ? (
                <Link href={row.href} className="font-medium underline-offset-4 hover:underline">
                  {row.name}
                </Link>
              ) : (
                <span className="font-medium">{row.name}</span>
              )}
              {row.channel ? <span className="block text-sm text-muted">{row.channel}</span> : null}
            </div>
            <div className="min-w-0">
              {row.tel ? (
                <a
                  href={row.tel}
                  className="inline-flex min-h-11 items-center text-accent underline underline-offset-4 md:min-h-0"
                >
                  {row.phone}
                </a>
              ) : (
                <span className="text-muted">{t("noPhone")}</span>
              )}
            </div>
            <div className="min-w-0 text-sm text-muted">
              <span className="block truncate">{row.professional}</span>
              <span className="block truncate">{row.room}</span>
            </div>
            {canWrite ? (
              <div className="flex gap-2 md:justify-end">
                {button(row, index, "confirmed")}
                {button(row, index, "cancelled")}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
