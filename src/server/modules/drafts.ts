import { and, count, desc, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { type DraftKind } from "@/lib/domain";
import { authorize, can, type Ctx, write, type WriteCtx } from "@/server/context";
import { t } from "@/server/db";
import { AppError } from "@/server/errors";
import * as v from "@/server/validation";
import { createLead, findLead, leadInput, moveLead, moveLeadInput } from "./leads";
import { findPatient } from "./patients";
import { findPlan, movePlan, movePlanInput } from "./plans";
import { createTask, taskInput } from "./tasks";

export const messageInput = z
  .object({
    channel: z.enum(["whatsapp", "email", "sms"]),
    body: v.text(1500),
    leadId: v.optionalUuid.default(null),
    patientId: v.optionalUuid.default(null),
  })
  .refine((m) => (m.leadId === null) !== (m.patientId === null), {
    error: "patient_or_lead",
    path: ["leadId"],
  });
export const stageChangeInput = z.union([
  z.object({ leadId: v.uuid, move: moveLeadInput }),
  z.object({ planId: v.uuid, move: movePlanInput }),
]);

const PAYLOADS = {
  lead: leadInput,
  task: taskInput,
  message: messageInput,
  stage_change: stageChangeInput,
} satisfies Record<DraftKind, z.ZodType>;

/** Stores what an agent proposes. Nothing else changes until a person approves it. */
export async function proposeDraft<K extends DraftKind>(
  ctx: Ctx,
  kind: K,
  summary: string,
  payload: z.input<(typeof PAYLOADS)[K]>,
) {
  if (ctx.actor.type !== "agent" || !ctx.actor.token) throw new AppError("forbidden");
  const tokenId = ctx.actor.token.id;
  PAYLOADS[kind].parse(payload);
  const ref = payload as { leadId?: string | null; patientId?: string | null; planId?: string | null };
  return write(ctx, async (w) => {
    // The agent may only point at records its owner can see.
    if (ref.leadId) await findLead(w, ref.leadId);
    if (ref.patientId) await findPatient(w, ref.patientId);
    if (ref.planId) await findPlan(w, ref.planId);
    const [draft] = await w.db
      .insert(t.agentDrafts)
      .values({
        clinicId: w.clinic.id,
        tokenId,
        kind,
        summary: v.text(300).parse(summary),
        payload: payload as Record<string, unknown>,
        leadId: ref.leadId ?? null,
        patientId: ref.patientId ?? null,
        planId: ref.planId ?? null,
        createdAt: w.now(),
      })
      .returning();
    if (!draft) throw new AppError("conflict");
    w.audit({
      action: "draft.proposed",
      entity: "draft",
      entityId: draft.id,
      patientId: draft.patientId,
      changes: { kind },
    });
    return draft;
  });
}

export async function listDrafts(ctx: Ctx, view: "pending" | "decided", limit = 50) {
  authorize(ctx, "drafts:review");
  return ctx.db
    .select({
      draft: t.agentDrafts,
      token: t.apiTokens.name,
      decidedBy: t.users.name,
      lead: { name: t.leads.name, phone: t.leads.phone, email: t.leads.email },
      patient: {
        firstName: t.patients.firstName,
        lastName: t.patients.lastName,
        phone: t.patients.phone,
        email: t.patients.email,
      },
      plan: { number: t.treatmentPlans.number, title: t.treatmentPlans.title, stage: t.treatmentPlans.stage },
    })
    .from(t.agentDrafts)
    .innerJoin(t.apiTokens, eq(t.apiTokens.id, t.agentDrafts.tokenId))
    .leftJoin(t.users, eq(t.users.id, t.agentDrafts.decidedBy))
    .leftJoin(t.leads, eq(t.leads.id, t.agentDrafts.leadId))
    .leftJoin(t.patients, eq(t.patients.id, t.agentDrafts.patientId))
    .leftJoin(t.treatmentPlans, eq(t.treatmentPlans.id, t.agentDrafts.planId))
    .where(
      and(
        eq(t.agentDrafts.clinicId, ctx.clinic.id),
        view === "pending" ? eq(t.agentDrafts.status, "pending") : ne(t.agentDrafts.status, "pending"),
      ),
    )
    .orderBy(desc(view === "pending" ? t.agentDrafts.createdAt : t.agentDrafts.decidedAt))
    .limit(limit);
}
export type DraftRow = Awaited<ReturnType<typeof listDrafts>>[number];

export async function pendingDraftCount(ctx: Ctx): Promise<number> {
  if (!can(ctx, "drafts:review")) return 0;
  const [row] = await ctx.db
    .select({ n: count() })
    .from(t.agentDrafts)
    .where(and(eq(t.agentDrafts.clinicId, ctx.clinic.id), eq(t.agentDrafts.status, "pending")));
  return row?.n ?? 0;
}

async function lockPending(w: WriteCtx, id: string) {
  const [draft] = z.uuid().safeParse(id).success
    ? await w.db
        .select()
        .from(t.agentDrafts)
        .where(and(eq(t.agentDrafts.id, id), eq(t.agentDrafts.clinicId, w.clinic.id)))
        .for("update")
    : [];
  if (!draft) throw new AppError("not_found");
  if (draft.status !== "pending") throw new AppError("already_decided");
  return draft;
}

/**
 * Applies a draft in the name of the person who approves it, with that person's permissions. Approving a
 * message does not send it: v1 has no outbound channel, so the person sends it from their own phone or mailbox.
 */
export async function approveDraft(ctx: Ctx, id: string, edits: { body?: string } = {}) {
  authorize(ctx, "drafts:review");
  if (ctx.actor.type !== "user") throw new AppError("forbidden");
  return write(ctx, async (w) => {
    const draft = await lockPending(w, id);
    const asPerson: WriteCtx = { ...w, activity: (entry) => w.activity({ ...entry, viaAgent: true }) };
    let payload = draft.payload;
    let created: { leadId?: string } = {};
    let edited = false;
    switch (draft.kind) {
      case "lead":
        created = { leadId: (await createLead(asPerson, PAYLOADS.lead.parse(payload))).id };
        break;
      case "task":
        await createTask(asPerson, PAYLOADS.task.parse(payload));
        break;
      case "stage_change": {
        const change = stageChangeInput.parse(payload);
        if ("planId" in change) await movePlan(asPerson, change.planId, change.move);
        else await moveLead(asPerson, change.leadId, change.move);
        break;
      }
      case "message": {
        const message = messageInput.parse(payload);
        const body = edits.body === undefined ? message.body : v.text(1500).parse(edits.body);
        edited = body !== message.body;
        payload = { ...payload, body };
        asPerson.activity({
          type: "message.approved",
          leadId: message.leadId,
          patientId: message.patientId,
          payload: { channel: message.channel, body },
        });
      }
    }
    await w.db
      .update(t.agentDrafts)
      .set({
        ...created,
        payload,
        status: "approved",
        editedByHuman: edited,
        decidedBy: w.actor.userId,
        decidedAt: w.now(),
      })
      .where(eq(t.agentDrafts.id, id));
    w.audit({
      action: "draft.approved",
      entity: "draft",
      entityId: id,
      patientId: draft.patientId,
      changes: { kind: draft.kind, edited },
    });
  });
}

export async function rejectDraft(ctx: Ctx, id: string, note: unknown) {
  authorize(ctx, "drafts:review");
  if (ctx.actor.type !== "user") throw new AppError("forbidden");
  const decisionNote = v.optionalText(300).parse(note);
  return write(ctx, async (w) => {
    const draft = await lockPending(w, id);
    await w.db
      .update(t.agentDrafts)
      .set({ status: "rejected", decidedBy: w.actor.userId, decidedAt: w.now(), decisionNote })
      .where(eq(t.agentDrafts.id, id));
    w.audit({
      action: "draft.rejected",
      entity: "draft",
      entityId: id,
      patientId: draft.patientId,
      changes: { kind: draft.kind },
    });
  });
}
