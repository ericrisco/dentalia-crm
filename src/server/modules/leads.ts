import { and, asc, count, desc, eq, ilike, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { normalizePhone } from "@/lib/contact";
import {
  CHANNELS,
  CONTACT_OUTCOMES,
  LEAD_INTERESTS,
  LEAD_LOST_REASONS,
  LEAD_SOURCES,
  LEAD_STAGES,
  type LeadStage,
  LOCALES,
} from "@/lib/domain";
import { diff } from "@/server/audit";
import { authorize, type Ctx, write, type WriteCtx } from "@/server/context";
import { t } from "@/server/db";
import { AppError } from "@/server/errors";
import * as v from "@/server/validation";
import { createPatient, findPatient, type PatientInput } from "./patients";
import { cancelCadence, startCadence } from "./cadences";

const leadFields = z.object({
  name: v.text(120),
  email: v.optionalEmail.default(null),
  phone: v.optionalPhone.default(null),
  source: z.enum(LEAD_SOURCES, "required"),
  subSource: v.optionalText(80).default(null),
  campaign: v.optionalText(120).default(null),
  gclid: v.optionalText(200).default(null),
  fbclid: v.optionalText(200).default(null),
  referrerPatientId: v.optionalUuid.default(null),
  interest: z.enum(LEAD_INTERESTS).default("other"),
  message: v.optionalText(2000).default(null),
  preferredLocale: z.enum(LOCALES).default("es-ES"),
  marketingConsent: v.checkbox.default(false),
  ownerId: v.optionalUuid.default(null),
  externalId: v.optionalText(120).default(null),
});
const reachable = <T extends { phone: string | null; email: string | null }>(lead: T) =>
  lead.phone !== null || lead.email !== null;
const phoneOrEmail = { error: "phone_or_email", path: ["phone"] };

export const leadInput = leadFields.refine(reachable, phoneOrEmail);
export type LeadInput = z.input<typeof leadInput>;

/** What a person may correct on an existing lead. Attribution ids, consent, owner and the message stay. */
export const leadDetailsInput = leadFields
  .pick({
    name: true,
    email: true,
    phone: true,
    source: true,
    interest: true,
    campaign: true,
    preferredLocale: true,
  })
  .refine(reachable, phoneOrEmail);
export type LeadDetailsInput = z.input<typeof leadDetailsInput>;

export const leadFilters = z.object({
  q: z.string().trim().max(100).catch(""),
  stage: z.enum(LEAD_STAGES).optional().catch(undefined),
  source: z.enum(LEAD_SOURCES).optional().catch(undefined),
  owner: z.uuid().optional().catch(undefined),
  /** Only leads nobody has answered within the clinic's limit. */
  late: z.literal("1").optional().catch(undefined),
  page: v.page,
});
export type LeadFilters = z.infer<typeof leadFilters>;

const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;
const lateBefore = (ctx: Ctx) => new Date(ctx.now().getTime() - ctx.clinic.leadSlaMinutes * 60_000);
/** Waiting for a first answer: still open and nobody has reached out. */
const waiting = and(eq(t.leads.stage, "new"), isNull(t.leads.firstResponseAt));

export function leadWhere(ctx: Ctx, filters: Omit<LeadFilters, "page" | "stage">) {
  // An agent that gets masked contact data must not be able to guess it by searching.
  const blind = ctx.actor.type === "agent" && !ctx.actor.token?.scopes.includes("patients:read-contact");
  const phone = blind ? "" : filters.q.replace(/\D/g, "");
  return and(
    eq(t.leads.clinicId, ctx.clinic.id),
    filters.q
      ? or(
          ilike(sql`unaccent(${t.leads.name})`, sql`unaccent(${like(filters.q)})`),
          blind ? undefined : ilike(t.leads.email, like(filters.q)),
          phone.length >= 4 ? ilike(t.leads.phoneNormalized, like(phone)) : undefined,
        )
      : undefined,
    filters.source ? eq(t.leads.source, filters.source) : undefined,
    filters.owner ? eq(t.leads.ownerId, filters.owner) : undefined,
    filters.late ? and(waiting, lt(t.leads.createdAt, lateBefore(ctx))) : undefined,
  );
}

export async function listLeads(ctx: Ctx, filters: LeadFilters) {
  authorize(ctx, "leads:read");
  const base = leadWhere(ctx, filters);
  const where = and(base, filters.stage ? eq(t.leads.stage, filters.stage) : undefined);
  const [rows, byStage] = await Promise.all([
    ctx.db
      .select({ lead: t.leads, owner: t.users.name })
      .from(t.leads)
      .leftJoin(t.users, eq(t.users.id, t.leads.ownerId))
      .where(where)
      // Unanswered leads first, the longest wait on top; then the most recent.
      .orderBy(
        sql`case when ${waiting} then 0 else 1 end`,
        sql`case when ${waiting} then ${t.leads.createdAt} end asc`,
        desc(t.leads.createdAt),
      )
      .limit(v.PAGE_SIZE)
      .offset((filters.page - 1) * v.PAGE_SIZE),
    ctx.db.select({ stage: t.leads.stage, n: count() }).from(t.leads).where(base).groupBy(t.leads.stage),
  ]);
  const counts = Object.fromEntries(
    LEAD_STAGES.map((s) => [s, byStage.find((row) => row.stage === s)?.n ?? 0]),
  ) as Record<LeadStage, number>;
  const all = byStage.reduce((sum, row) => sum + row.n, 0);
  return { rows, counts, all, total: filters.stage ? counts[filters.stage] : all };
}

/** Leads past the answer limit, for the "Today" screen. */
export async function waitingLeads(ctx: Ctx, limit = 6) {
  authorize(ctx, "leads:read");
  const where = and(eq(t.leads.clinicId, ctx.clinic.id), waiting);
  const [rows, [total]] = await Promise.all([
    ctx.db.select().from(t.leads).where(where).orderBy(asc(t.leads.createdAt)).limit(limit),
    ctx.db
      .select({
        n: count(),
        late: sql<number>`count(*) filter (where ${lt(t.leads.createdAt, lateBefore(ctx))})`.mapWith(Number),
      })
      .from(t.leads)
      .where(where),
  ]);
  return { rows, total: total?.n ?? 0, late: total?.late ?? 0 };
}

export async function findLead(ctx: Ctx, id: string) {
  const [lead] = z.uuid().safeParse(id).success
    ? await ctx.db
        .select()
        .from(t.leads)
        .where(and(eq(t.leads.id, id), eq(t.leads.clinicId, ctx.clinic.id)))
    : [];
  if (!lead) throw new AppError("not_found");
  return lead;
}

export async function getLead(ctx: Ctx, id: string) {
  authorize(ctx, "leads:read");
  const lead = await findLead(ctx, id);
  const [attempts, appointments, owner, referrer] = await Promise.all([
    ctx.db
      .select({ attempt: t.contactAttempts, user: t.users.name })
      .from(t.contactAttempts)
      .leftJoin(t.users, eq(t.users.id, t.contactAttempts.userId))
      .where(and(eq(t.contactAttempts.leadId, id), eq(t.contactAttempts.clinicId, ctx.clinic.id)))
      .orderBy(desc(t.contactAttempts.occurredAt)),
    ctx.db
      .select({
        id: t.appointments.id,
        startsAt: t.appointments.startsAt,
        status: t.appointments.status,
        type: t.appointments.type,
        professional: t.users.name,
      })
      .from(t.appointments)
      .innerJoin(t.users, eq(t.users.id, t.appointments.professionalId))
      .where(and(eq(t.appointments.leadId, id), eq(t.appointments.clinicId, ctx.clinic.id)))
      .orderBy(desc(t.appointments.startsAt)),
    lead.ownerId
      ? ctx.db
          .select({ name: t.users.name })
          .from(t.users)
          .where(and(eq(t.users.id, lead.ownerId), eq(t.users.clinicId, ctx.clinic.id)))
          .then((r) => r[0]?.name ?? null)
      : null,
    lead.referrerPatientId
      ? ctx.db
          .select({ id: t.patients.id, firstName: t.patients.firstName, lastName: t.patients.lastName })
          .from(t.patients)
          .where(and(eq(t.patients.id, lead.referrerPatientId), eq(t.patients.clinicId, ctx.clinic.id)))
          .then((r) => r[0] ?? null)
      : null,
  ]);
  return { lead, attempts, appointments, owner, referrer };
}

async function checkOwner(ctx: Ctx, ownerId: string | null) {
  if (!ownerId) return;
  const [user] = await ctx.db
    .select({ id: t.users.id })
    .from(t.users)
    .where(and(eq(t.users.id, ownerId), eq(t.users.clinicId, ctx.clinic.id), eq(t.users.isActive, true)));
  if (!user) throw new AppError("not_found", {}, "ownerId");
}

export async function createLead(ctx: Ctx | WriteCtx, input: LeadInput) {
  authorize(ctx, "leads:write");
  const data = leadInput.parse(input);
  return write(ctx, async (w) => {
    await checkOwner(w, data.ownerId);
    if (data.referrerPatientId) await findPatient(w, data.referrerPatientId);
    const [lead] = await w.db
      .insert(t.leads)
      .values({
        ...data,
        phoneNormalized: normalizePhone(data.phone),
        clinicId: w.clinic.id,
        createdBy: w.actor.userId,
        createdAt: w.now(),
        stageChangedAt: w.now(),
      })
      .returning();
    if (!lead) throw new AppError("conflict");
    w.audit({
      action: "lead.created",
      entity: "lead",
      entityId: lead.id,
      changes: { source: lead.source, campaign: lead.campaign },
    });
    w.activity({ type: "lead.created", leadId: lead.id, payload: { source: lead.source } });
    await startCadence(w, "lead_created", { leadId: lead.id });
    return lead;
  });
}

/** Corrects a mistyped or badly imported lead. A converted lead is corrected in its patient record. */
export async function updateLead(ctx: Ctx, id: string, input: LeadDetailsInput) {
  authorize(ctx, "leads:write");
  const data = leadDetailsInput.parse(input);
  return write(ctx, async (w) => {
    const before = await findLead(w, id);
    if (before.patientId || before.stage === "converted") throw new AppError("lead_closed");
    const row = { ...data, phoneNormalized: normalizePhone(data.phone) };
    await w.db
      .update(t.leads)
      .set(row)
      .where(and(eq(t.leads.id, id), eq(t.leads.clinicId, w.clinic.id)));
    w.audit({
      action: "lead.updated",
      entity: "lead",
      entityId: id,
      changes: diff<Record<string, unknown>>(before, row, [
        "name",
        "phone",
        "phoneNormalized",
        "email",
        "interest",
      ]),
    });
  });
}

export async function assignLead(ctx: Ctx, id: string, ownerId: unknown) {
  authorize(ctx, "leads:write");
  const next = v.optionalUuid.parse(ownerId);
  return write(ctx, async (w) => {
    const lead = await findLead(w, id);
    await checkOwner(w, next);
    await w.db.update(t.leads).set({ ownerId: next }).where(eq(t.leads.id, lead.id));
    w.audit({
      action: "lead.assigned",
      entity: "lead",
      entityId: id,
      changes: { ownerId: { from: lead.ownerId, to: next } },
    });
  });
}

export const contactInput = z.object({
  channel: z.enum(CHANNELS, "required"),
  direction: z.enum(["inbound", "outbound"]).default("outbound"),
  outcome: z.enum(CONTACT_OUTCOMES, "required"),
  note: v.optionalText(500).default(null),
});
export type ContactInput = z.input<typeof contactInput>;

/** Logs a call or message. The first outbound one stops the speed-to-lead timer. */
export async function logContact(ctx: Ctx | WriteCtx, leadId: string, input: ContactInput) {
  authorize(ctx, "leads:write");
  const data = contactInput.parse(input);
  return write(ctx, async (w) => {
    const lead = await findLead(w, leadId);
    await w.db.insert(t.contactAttempts).values({
      ...data,
      clinicId: w.clinic.id,
      leadId,
      patientId: lead.patientId,
      userId: w.actor.userId,
      occurredAt: w.now(),
    });
    w.activity({
      type: "contact.logged",
      leadId,
      patientId: lead.patientId,
      payload: { channel: data.channel, direction: data.direction, outcome: data.outcome, note: data.note },
    });
    w.audit({
      action: "contact.logged",
      entity: "lead",
      entityId: leadId,
      patientId: lead.patientId,
      changes: { channel: data.channel, outcome: data.outcome },
    });
    if (data.direction === "outbound" && !lead.firstResponseAt) {
      await w.db.update(t.leads).set({ firstResponseAt: w.now() }).where(eq(t.leads.id, leadId));
      await cancelCadence(w, "lead_created", { leadId });
    }
    if (lead.stage === "new" && data.direction === "outbound") await setLeadStage(w, lead, "contacted");
  });
}

type Lead = typeof t.leads.$inferSelect;

/** Changes the stage and records it. Entry rules are checked by the callers. */
export async function setLeadStage(w: WriteCtx, lead: Lead, stage: LeadStage, extra: Partial<Lead> = {}) {
  if (lead.stage === stage) return;
  await w.db
    .update(t.leads)
    .set({ lostReason: null, lostNote: null, ...extra, stage, stageChangedAt: w.now() })
    .where(and(eq(t.leads.id, lead.id), eq(t.leads.clinicId, w.clinic.id)));
  const payload = { from: lead.stage, to: stage, reason: extra.lostReason ?? null };
  w.activity({
    type: "lead.stage_changed",
    leadId: lead.id,
    patientId: lead.patientId ?? extra.patientId ?? null,
    payload,
  });
  w.audit({
    action: "lead.stage_changed",
    entity: "lead",
    entityId: lead.id,
    patientId: lead.patientId,
    changes: payload,
  });
}

export const moveLeadInput = z.discriminatedUnion("stage", [
  z.object({ stage: z.literal("new") }),
  z.object({
    stage: z.literal("contacted"),
    channel: z.enum(CHANNELS).optional(),
    outcome: z.enum(CONTACT_OUTCOMES).optional(),
  }),
  z.object({ stage: z.literal("visit_booked") }),
  z.object({ stage: z.literal("attended") }),
  z.object({
    stage: z.literal("lost"),
    lostReason: z.enum(LEAD_LOST_REASONS, "reason_required"),
    lostNote: v.optionalText(500).default(null),
  }),
]);
export type MoveLeadInput = z.input<typeof moveLeadInput>;

/**
 * Moves a card on the acquisition board. Each stage has an entry rule, so the board always tells the truth:
 * contacted needs a logged contact, booked and attended need an appointment, lost needs a reason.
 * Conversion has its own function because it creates or links a patient.
 */
export async function moveLead(ctx: Ctx | WriteCtx, id: string, input: MoveLeadInput) {
  authorize(ctx, "leads:write");
  const data = moveLeadInput.parse(input);
  return write(ctx, async (w) => {
    const lead = await findLead(w, id);
    if (lead.stage === "converted") throw new AppError("lead_closed");
    if (lead.stage === data.stage) return;
    const appointments = () =>
      w.db
        .select({ status: t.appointments.status })
        .from(t.appointments)
        .where(and(eq(t.appointments.leadId, id), eq(t.appointments.clinicId, w.clinic.id)));
    switch (data.stage) {
      case "new":
        if (lead.firstResponseAt) throw new AppError("move_not_allowed");
        return setLeadStage(w, lead, "new");
      case "contacted":
        if (!lead.firstResponseAt) {
          if (!data.channel || !data.outcome) throw new AppError("reason_required", {}, "channel");
          await logContact(w, id, { channel: data.channel, outcome: data.outcome });
          if (lead.stage === "new") return;
        }
        return setLeadStage(w, lead, "contacted");
      case "visit_booked":
        if (!(await appointments()).some((a) => a.status === "booked" || a.status === "confirmed"))
          throw new AppError("visit_required");
        return setLeadStage(w, lead, "visit_booked");
      case "attended":
        if (!(await appointments()).some((a) => a.status === "attended"))
          throw new AppError("visit_required");
        return setLeadStage(w, lead, "attended");
      case "lost":
        await cancelCadence(w, "lead_created", { leadId: id });
        return setLeadStage(w, lead, "lost", { lostReason: data.lostReason, lostNote: data.lostNote });
    }
  });
}

/**
 * Turns a lead into a patient, or links it to an existing one. The source, campaign and referrer travel with
 * it, and its history (contacts, activities, appointments, tasks) is attached to the patient.
 */
export async function convertLead(
  ctx: Ctx,
  id: string,
  input: { patientId?: string | null } & Partial<PatientInput>,
) {
  authorize(ctx, "leads:write");
  authorize(ctx, "patients:write");
  return write(ctx, async (w) => {
    const lead = await findLead(w, id);
    if (lead.patientId || lead.stage === "converted") throw new AppError("lead_closed");
    const [firstName = lead.name, ...rest] = lead.name.split(/\s+/);
    const existingId = v.optionalUuid.parse(input.patientId ?? null);
    const patient = existingId
      ? await findPatient(w, existingId)
      : await createPatient(w, {
          firstName,
          lastName: rest.join(" ") || "—",
          email: lead.email,
          phone: lead.phone,
          preferredLocale: lead.preferredLocale,
          referrerPatientId: lead.referrerPatientId,
          ...input,
          // Attribution always comes from the lead, never from the form.
          source: lead.source,
          campaign: lead.campaign,
        });
    const link = { patientId: patient.id };
    for (const table of [t.contactAttempts, t.activities, t.appointments, t.tasks, t.notes] as const) {
      await w.db
        .update(table)
        .set(link)
        .where(and(eq(table.leadId, id), eq(table.clinicId, w.clinic.id), isNull(table.patientId)));
    }
    await cancelCadence(w, "lead_created", { leadId: id });
    await setLeadStage(w, lead, "converted", { patientId: patient.id, convertedAt: w.now() });
    w.audit({
      action: "lead.converted",
      entity: "lead",
      entityId: id,
      patientId: patient.id,
      changes: { linkedToExisting: existingId !== null },
    });
    return patient;
  });
}

/** Open leads with the same phone or email, shown while creating one. */
export async function similarLeads(ctx: Ctx, phone: string | null, email: string | null) {
  authorize(ctx, "leads:read");
  const normalized = normalizePhone(phone);
  if (!normalized && !email) return [];
  return ctx.db
    .select({ id: t.leads.id, name: t.leads.name, stage: t.leads.stage })
    .from(t.leads)
    .where(
      and(
        eq(t.leads.clinicId, ctx.clinic.id),
        inArray(t.leads.stage, ["new", "contacted", "visit_booked", "attended"]),
        or(
          normalized ? eq(t.leads.phoneNormalized, normalized) : undefined,
          email ? eq(sql`lower(${t.leads.email})`, email.toLowerCase()) : undefined,
        ),
      ),
    )
    .limit(5);
}
