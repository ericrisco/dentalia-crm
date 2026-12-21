import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { NOTE_KINDS, type NoteKind } from "@/lib/domain";
import { auditRead, authorize, can, type Ctx, write } from "@/server/context";
import { t } from "@/server/db";
import { AppError } from "@/server/errors";
import * as v from "@/server/validation";
import { findLead } from "./leads";
import { findPatient } from "./patients";
import { findPlan } from "./plans";
import { isScoped } from "./scope";

const noteInput = z.object({
  kind: z.enum(NOTE_KINDS),
  body: v.text(5000),
  isSubjective: v.checkbox.default(false),
  planId: v.optionalUuid.default(null),
});

/** Kinds of note this person may read. Anything else is left out of the query, not hidden afterwards. */
export function readableNotes(ctx: Ctx): NoteKind[] {
  return NOTE_KINDS.filter((kind) => can(ctx, `notes:${kind}:read`));
}

export async function addNote(
  ctx: Ctx,
  subject: { patientId: string } | { leadId: string },
  input: z.input<typeof noteInput>,
) {
  const data = noteInput.parse(input);
  authorize(ctx, `notes:${data.kind}:write`);
  return write(ctx, async (w) => {
    if ("patientId" in subject) await findPatient(w, subject.patientId);
    else {
      authorize(w, "leads:read");
      await findLead(w, subject.leadId);
      if (data.kind === "clinical") throw new AppError("forbidden");
    }
    if (
      data.planId &&
      "patientId" in subject &&
      (await findPlan(w, data.planId)).patientId !== subject.patientId
    )
      throw new AppError("not_found", {}, "planId");
    const [note] = await w.db
      .insert(t.notes)
      .values({
        ...data,
        ...subject,
        isSubjective: data.kind === "clinical" && data.isSubjective,
        clinicId: w.clinic.id,
        authorId: w.actor.userId!,
        createdAt: w.now(),
      })
      .returning();
    // The audit log proves who wrote and when. It never copies the text.
    w.audit({
      action: `note.${data.kind}_added`,
      entity: "note",
      entityId: note?.id,
      patientId: "patientId" in subject ? subject.patientId : null,
    });
    return note;
  });
}

export interface TimelineItem extends Record<string, unknown> {
  id: string;
  source: "activity" | "note";
  type: string;
  payload: Record<string, string | number | boolean | null>;
  body: string | null;
  actor: string | null;
  viaAgent: boolean;
  planId: string | null;
  occurredAt: Date;
}

export const TIMELINE_PAGE = 20;

/** One ordered history of a patient, lead or plan: activities plus the notes this person may read. */
export async function timeline(ctx: Ctx, subject: { patientId: string } | { leadId: string }, page = 1) {
  const isPatient = "patientId" in subject;
  authorize(ctx, isPatient ? "patients:read" : "leads:read");
  const id = isPatient ? subject.patientId : subject.leadId;
  if (isPatient) await findPatient(ctx, id);
  else await findLead(ctx, id);
  const column = sql.raw(isPatient ? "patient_id" : "lead_id");
  const kinds = readableNotes(ctx);
  const noteFilter =
    kinds.length > 0
      ? sql`n.kind in (${sql.join(
          kinds.map((kind) => sql`${kind}`),
          sql`, `,
        )})`
      : sql`false`;
  const moneyFilter = can(ctx, "money:read")
    ? sql`true`
    : sql`a.type not like 'payment.%' and a.type not like 'financing.%' and a.type not like 'quote.%'`;
  const planFilter = isScoped(ctx)
    ? sql`(a.plan_id is null or exists (select 1 from treatment_plans p where p.id = a.plan_id and p.dentist_id = ${ctx.actor.userId}))`
    : sql`true`;
  const { rows } = await ctx.db.execute<TimelineItem>(sql`
    select x.id, x.source, x.type, x.payload, x.body, u.name as actor, x.via_agent as "viaAgent", x.plan_id as "planId", x.occurred_at as "occurredAt"
    from (
      select a.id, 'activity' as source, a.type, a.payload, null::text as body, a.actor_id, a.via_agent, a.plan_id, a.occurred_at
      from activities a where a.clinic_id = ${ctx.clinic.id} and a.${column} = ${id} and ${moneyFilter} and ${planFilter}
      union all
      select n.id, 'note', 'note.' || n.kind, jsonb_build_object('subjective', n.is_subjective), n.body, n.author_id, false, n.plan_id, n.created_at
      from notes n where n.clinic_id = ${ctx.clinic.id} and n.${column} = ${id} and ${noteFilter}
    ) x left join users u on u.id = x.actor_id
    order by x.occurred_at desc, x.id desc
    limit ${TIMELINE_PAGE + 1} offset ${(page - 1) * TIMELINE_PAGE}`);
  const items = rows.slice(0, TIMELINE_PAGE).map((row) => ({ ...row, occurredAt: new Date(row.occurredAt) }));
  const clinicalRead = items.filter((item) => item.type === "note.clinical").map((item) => item.id);
  if (clinicalRead.length > 0)
    await auditRead(ctx, {
      action: "clinical_notes.read",
      entity: "note",
      patientId: id,
      changes: { notes: clinicalRead },
    });
  return { items, hasMore: rows.length > TIMELINE_PAGE };
}

/** Notes of one kind, newest first. Reading clinical notes leaves an audit row. */
export async function patientNotes(ctx: Ctx, patientId: string, kind: NoteKind) {
  authorize(ctx, `notes:${kind}:read`);
  await findPatient(ctx, patientId);
  const rows = await ctx.db
    .select({ note: t.notes, author: t.users.name })
    .from(t.notes)
    .innerJoin(t.users, eq(t.users.id, t.notes.authorId))
    .where(and(eq(t.notes.clinicId, ctx.clinic.id), eq(t.notes.patientId, patientId), eq(t.notes.kind, kind)))
    .orderBy(sql`${t.notes.createdAt} desc`);
  if (kind === "clinical")
    await auditRead(ctx, {
      action: "clinical_notes.read",
      entity: "note",
      patientId,
      changes: { notes: rows.map((row) => row.note.id) },
    });
  return rows;
}
