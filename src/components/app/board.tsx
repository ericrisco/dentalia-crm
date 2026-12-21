"use client";

import { CalendarClock, Ellipsis } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { type ReactNode, startTransition, useOptimistic, useState } from "react";
import { cn } from "@/lib/utils";
import { type FormState } from "@/lib/form-state";
import { Button } from "../ui/button";
import { useErrorText } from "../ui/form";
import { Menu, MenuItem } from "../ui/menu";
import { useToast } from "../ui/toast";

export interface BoardCard {
  id: string;
  href: string;
  title: string;
  lines: string[];
  amount?: string;
  followup?: { text: string; late: boolean } | null;
  owner?: string;
  age: string;
  /** Stages this card may move to from here. */
  moves: string[];
}
export interface BoardColumn {
  stage: string;
  label: string;
  hint: string;
  count: number;
  amount?: string;
  cards: BoardCard[];
}

/**
 * Columns with cards. A card moves by dragging or from its "Move to" menu, which works with the keyboard, with
 * a screen reader and on a phone. Both ways call `move`; stages that need one more fact open a dialog instead.
 */
export function Board({
  columns,
  move,
  ask,
  label,
}: {
  columns: BoardColumn[];
  move: (id: string, stage: string) => Promise<FormState>;
  ask: (card: BoardCard, stage: string) => boolean;
  label: string;
}) {
  const t = useTranslations("pipeline");
  const toast = useToast();
  const errorText = useErrorText();
  const [dragged, setDragged] = useState<{ card: BoardCard; from: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [shown, place] = useOptimistic(columns, (state, { id, stage }: { id: string; stage: string }) => {
    const card = state.flatMap((column) => column.cards).find((c) => c.id === id);
    if (!card) return state;
    return state.map((column) => {
      const cards = column.cards.filter((c) => c.id !== id);
      const had = cards.length !== column.cards.length;
      if (column.stage === stage)
        return { ...column, cards: [card, ...cards], count: column.count + (had ? 0 : 1) };
      return had ? { ...column, cards, count: column.count - 1 } : column;
    });
  });
  const request = (card: BoardCard, stage: string) => {
    if (ask(card, stage)) return;
    startTransition(async () => {
      place({ id: card.id, stage });
      const result = await move(card.id, stage);
      const target = columns.find((column) => column.stage === stage)?.label ?? stage;
      if (result.status === "error") toast(errorText(result) ?? "", "negative");
      else toast(t("movedTo", { name: card.title, stage: target }));
    });
  };
  return (
    <div
      className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <ol className="flex min-w-max gap-3">
        {shown.map((column) => {
          const accepts = dragged !== null && dragged.card.moves.includes(column.stage);
          return (
            <li
              key={column.stage}
              className={cn(
                "flex w-72 flex-col rounded-card bg-raised",
                accepts && "ring-2 ring-accent/40",
                over === column.stage && accepts && "bg-accent-soft ring-accent",
                dragged && !accepts && dragged.from !== column.stage && "opacity-50",
              )}
              onDragOver={(event) => {
                if (!accepts) return;
                event.preventDefault();
                setOver(column.stage);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged && accepts) request(dragged.card, column.stage);
                setDragged(null);
                setOver(null);
              }}
            >
              <div className="px-3.5 pt-3 pb-2">
                <h2 className="flex items-baseline justify-between gap-2 font-semibold">
                  {column.label} <span className="font-normal text-muted">{column.count}</span>
                </h2>
                <p className="text-sm text-muted">{column.amount ?? column.hint}</p>
              </div>
              <ul className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
                {column.cards.map((card) => (
                  <li
                    key={card.id}
                    draggable={card.moves.length > 0}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", card.id);
                      setDragged({ card, from: column.stage });
                    }}
                    onDragEnd={() => {
                      setDragged(null);
                      setOver(null);
                    }}
                    className={cn(
                      "relative rounded-card border border-border bg-surface p-3",
                      card.moves.length > 0 && "cursor-grab active:cursor-grabbing",
                      dragged?.card.id === card.id && "opacity-40",
                    )}
                  >
                    <div className="flex items-start gap-1">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={card.href}
                          draggable={false}
                          className="block font-medium underline-offset-4 hover:underline"
                        >
                          {card.title}
                        </Link>
                        {card.lines.map((line) => (
                          <p key={line} className="truncate text-sm text-muted">
                            {line}
                          </p>
                        ))}
                      </div>
                      {card.moves.length > 0 ? (
                        <MoveMenu card={card} columns={columns} onMove={(stage) => request(card, stage)} />
                      ) : null}
                    </div>
                    <div className="mt-2 flex items-end justify-between gap-2">
                      <span>
                        {card.amount ? <span className="block font-semibold">{card.amount}</span> : null}
                        {card.followup ? (
                          <span
                            className={cn(
                              "flex items-center gap-1.5 text-sm",
                              card.followup.late ? "font-medium text-negative" : "text-muted",
                            )}
                          >
                            <CalendarClock className="size-4" aria-hidden /> {card.followup.text}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-right text-sm text-muted">
                        {card.owner ? <span className="block">{card.owner}</span> : null}
                        <span title={t("inStage")}>{card.age}</span>
                      </span>
                    </div>
                  </li>
                ))}
                {column.cards.length === 0 ? (
                  <li className="px-1.5 py-2 text-sm text-muted">{t("columnEmpty")}</li>
                ) : null}
                {column.count > column.cards.length ? (
                  <li className="px-1.5 py-1 text-sm text-muted">
                    {t("more", { count: column.count - column.cards.length })}
                  </li>
                ) : null}
              </ul>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function MoveMenu({
  card,
  columns,
  onMove,
}: {
  card: BoardCard;
  columns: BoardColumn[];
  onMove: (stage: string) => void;
}): ReactNode {
  const t = useTranslations("pipeline");
  return (
    <Menu
      label={t("moveTo")}
      trigger={
        <Button
          variant="ghost"
          size="icon"
          className="-mt-2 -mr-2 size-10"
          aria-label={t("moveCard", { name: card.title })}
        >
          <Ellipsis aria-hidden />
        </Button>
      }
    >
      {columns
        .filter((column) => card.moves.includes(column.stage))
        .map((column) => (
          <MenuItem key={column.stage} onSelect={() => onMove(column.stage)}>
            {column.label}
          </MenuItem>
        ))}
    </Menu>
  );
}
