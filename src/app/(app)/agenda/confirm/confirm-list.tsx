"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { CancelReasonSelect } from "@/components/app/cancel-visit";
import { RebookOffer } from "@/components/app/rebook-offer";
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
 * or to the page title when no row follows: the browser would drop it on the body. A cancel may first ask, above
 * the list, whether to leave a call to give a new date; focus moves on once it is answered.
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
  const rebook = useTranslations("agenda.rebookCall");
  const [offer, setOffer] = useState<{ id: string; name: string; index: number } | null>(null);
  // The reason chosen for each row, sent along with its Cancel. The select comes after the button, so the keyboard
  // still goes from Confirm straight to Cancel.
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const focusRow = (index: number) => {
    const next = list.current?.children[index]?.querySelector<HTMLElement>("a[href], button:enabled");
    (next ?? document.getElementById(titleId))?.focus();
  };
  useEffect(() => {
    const last = pressed.current;
    pressed.current = null;
    if (!last || rows.some((row) => row.id === last.id)) return;
    const next = list.current?.children[last.index]?.querySelector<HTMLElement>("a[href], button:enabled");
    (next ?? document.getElementById(titleId))?.focus();
  }, [rows, titleId]);

  const notice = offer ? (
    <div className="mb-5">
      <RebookOffer
        key={offer.id}
        id={offer.id}
        question={rebook("offerNamed", { name: offer.name })}
        onClose={() => {
          setOffer(null);
          focusRow(offer.index);
        }}
      />
    </div>
  ) : null;
  if (rows.length === 0)
    return (
      <>
        {notice}
        {empty}
      </>
    );
  const button = (row: ConfirmRow, index: number, status: "confirmed" | "cancelled") => (
    <ActionButton
      action={async (state: FormState, data: FormData) => {
        const result = await visitStatusAction(row.id, state, data);
        // Someone else changed the visit meanwhile: show the list as it is now.
        if (result.status === "error") router.refresh();
        if (result.status === "ok" && (result.data as { offerCall?: boolean } | undefined)?.offerCall) {
          // The offer takes focus; the next row gets it once the offer is answered.
          pressed.current = null;
          setOffer({ id: row.id, name: row.name, index });
        }
        return result;
      }}
      hidden={status === "cancelled" ? { status, reason: reasons[row.id] ?? "" } : { status }}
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
    <>
      {notice}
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
                <div className="flex flex-wrap gap-2 md:justify-end">
                  {button(row, index, "confirmed")}
                  {button(row, index, "cancelled")}
                  <CancelReasonSelect
                    aria-label={t("reasonLabel", { name: row.name })}
                    empty={t("reasonEmpty")}
                    value={reasons[row.id] ?? ""}
                    onChange={(reason) => setReasons((all) => ({ ...all, [row.id]: reason }))}
                    className="min-w-0 flex-1 md:flex-none"
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
