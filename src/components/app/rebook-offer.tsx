"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { rebookCallAction } from "@/app/(app)/agenda/actions";
import { Button } from "@/components/ui/button";
import { useErrorText } from "@/components/ui/form";
import { Notice } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { DAY_PARTS, type DayPart } from "@/lib/domain";
import { cn } from "@/lib/utils";

/**
 * Asks, right after a cancel, whether to leave reception a call to give the person a new date, and which part of the
 * day suits them ("Any" unless someone chooses). Focus starts on "Leave a call", so a keyboard or screen reader lands
 * on the question.
 *
 * On the visit page it turns into what was left, and the page refreshes to show the part of the day. In a list, `onClose` takes it away after either answer and a
 * toast says what was left; the list then decides where focus goes.
 */
export function RebookOffer({
  id,
  question,
  call = null,
  titleId,
  onClose,
}: {
  id: string;
  question: string;
  /** Due day of the call already left for this visit. */
  call?: string | null;
  /** The page title, which takes focus when the notice goes on a page without a list. */
  titleId?: string;
  onClose?: () => void;
}) {
  const t = useTranslations("agenda.rebookCall");
  const dayParts = useTranslations("enums.dayPart");
  const format = useFormatter();
  const toast = useToast();
  const errorText = useErrorText();
  const router = useRouter();
  const [left, setLeft] = useState(call);
  const [closed, setClosed] = useState(false);
  const [dayPart, setDayPart] = useState<DayPart>("any");
  const [pending, start] = useTransition();
  const questionId = useId();
  const leave = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    (left ? done : leave).current?.focus();
  }, [left]);

  const date = (day: string) =>
    format.dateTime(new Date(`${day}T00:00:00Z`), {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });
  const close = () => {
    if (onClose) return onClose();
    setClosed(true);
    if (titleId) document.getElementById(titleId)?.focus();
  };
  const leaveCall = () => {
    if (pending) return;
    start(async () => {
      const result = await rebookCallAction(id, dayPart);
      if (result.status === "ok") {
        const { dueOn } = result.data as { dueOn: string };
        if (onClose) {
          toast(t("left", { date: date(dueOn) }));
          onClose();
        } else {
          setLeft(dueOn);
          router.refresh();
        }
        return;
      }
      // Someone changed the visit or the person meanwhile: nothing was left.
      toast(errorText(result) ?? "", "negative");
      close();
      router.refresh();
    });
  };

  if (closed) return null;
  if (left)
    return (
      <Notice tone="positive">
        <p ref={done} tabIndex={-1} className="outline-none">
          {t("left", { date: date(left) })}.{" "}
          <Link href="/tasks?owner=all&due=week" className="font-medium underline underline-offset-4">
            {t("leftLink")}
          </Link>
        </p>
      </Notice>
    );
  return (
    <Notice tone="neutral">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <p id={questionId} className="font-medium sm:basis-full">
          {question}
        </p>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{t("dayPart")}</legend>
          <div className="flex flex-col gap-2 sm:flex-row">
            {DAY_PARTS.map((part) => (
              <label
                key={part}
                className={cn(
                  "relative flex h-11 cursor-pointer items-center rounded-control border px-3.5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                  dayPart === part
                    ? "border-primary bg-primary text-white"
                    : "border-control bg-surface hover:bg-active",
                )}
              >
                <input
                  type="radio"
                  name={`day-part-${id}`}
                  value={part}
                  checked={dayPart === part}
                  onChange={() => setDayPart(part)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
                {dayParts(part)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            ref={leave}
            variant="primary"
            className="w-full sm:w-auto"
            aria-describedby={questionId}
            aria-busy={pending}
            onClick={leaveCall}
          >
            {t("leave")}
          </Button>
          <Button className="w-full sm:w-auto" disabled={pending} onClick={close}>
            {t("dismiss")}
          </Button>
        </div>
      </div>
    </Notice>
  );
}
