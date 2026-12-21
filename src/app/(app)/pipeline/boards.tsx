"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { moveLeadAction } from "../leads/actions";
import { movePlanAction } from "../plans/actions";
import { Board, type BoardCard, type BoardColumn } from "@/components/app/board";
import { MoveLeadDialog } from "@/components/app/lead-dialogs";
import { type AcceptAlternative, AcceptQuote, RejectQuote } from "@/components/app/plan-dialogs";
import { type FormState } from "@/lib/form-state";
import { loadAcceptAction } from "./actions";

const withStage = (stage: string) => {
  const data = new FormData();
  data.set("stage", stage);
  return data;
};
const idle: FormState = { status: "idle" };

export function LeadBoard({ columns }: { columns: BoardColumn[] }) {
  const t = useTranslations("pipeline");
  const router = useRouter();
  const [asking, setAsking] = useState<{ card: BoardCard; stage: "contacted" | "lost" } | null>(null);
  return (
    <>
      <Board
        label={t("leads")}
        columns={columns}
        move={(id, stage) => moveLeadAction(id, idle, withStage(stage))}
        ask={(card, stage) => {
          if (stage === "visit_booked") {
            router.push(`/agenda/new?lead=${card.id}`);
            return true;
          }
          if (stage === "converted") {
            router.push(card.href);
            return true;
          }
          if (stage === "lost" || (stage === "contacted" && card.moves.includes("answer"))) {
            setAsking({ card, stage });
            return true;
          }
          return false;
        }}
      />
      {asking ? (
        <MoveLeadDialog
          leadId={asking.card.id}
          name={asking.card.title}
          stage={asking.stage}
          open
          onOpenChange={(open) => (open ? undefined : setAsking(null))}
        />
      ) : null}
    </>
  );
}

export function PlanBoard({ columns, currency }: { columns: BoardColumn[]; currency: string }) {
  const t = useTranslations("pipeline");
  const router = useRouter();
  const [rejecting, setRejecting] = useState<BoardCard | null>(null);
  const [accepting, setAccepting] = useState<{ card: BoardCard; alternatives: AcceptAlternative[] } | null>(
    null,
  );
  return (
    <>
      <Board
        label={t("plans")}
        columns={columns}
        move={(id, stage) => movePlanAction(id, idle, withStage(stage))}
        ask={(card, stage) => {
          if (stage === "presented") {
            router.push(card.href);
            return true;
          }
          if (stage === "rejected") {
            setRejecting(card);
            return true;
          }
          if (stage === "accepted" && card.moves.includes("decide")) {
            void loadAcceptAction(card.id).then((alternatives) =>
              alternatives ? setAccepting({ card, alternatives }) : router.push(card.href),
            );
            return true;
          }
          return false;
        }}
      />
      {rejecting ? (
        <RejectQuote
          planId={rejecting.id}
          open
          onOpenChange={(open) => (open ? undefined : setRejecting(null))}
        />
      ) : null}
      {accepting ? (
        <AcceptQuote
          planId={accepting.card.id}
          alternatives={accepting.alternatives}
          patientName={accepting.card.title}
          currency={currency}
          open
          onOpenChange={(open) => (open ? undefined : setAccepting(null))}
        />
      ) : null}
    </>
  );
}
