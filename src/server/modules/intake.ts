import { and, desc, eq } from "drizzle-orm";
import { createHmac } from "node:crypto";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import { LEAD_INTERESTS, LEAD_SOURCES } from "@/lib/domain";
import { authorize, type Ctx, type RequestInfo, systemActor, write } from "@/server/context";
import { decrypt, encrypt, randomToken, sameString } from "@/server/crypto";
import { type Database, t } from "@/server/db";
import { AppError, pgError } from "@/server/errors";
import { consume, type Limit } from "@/server/rate-limit";
import * as v from "@/server/validation";
import { createLead, leadInput } from "./leads";

const MAX_AGE_SECONDS = 300;
const WEBHOOK_LIMIT: Limit = { name: "webhook", max: 60, windowSeconds: 60 };

export async function listIntakeSources(ctx: Ctx) {
  authorize(ctx, "settings:manage");
  return ctx.db
    .select({
      id: t.intakeSources.id,
      name: t.intakeSources.name,
      source: t.intakeSources.source,
      isActive: t.intakeSources.isActive,
      lastUsedAt: t.intakeSources.lastUsedAt,
    })
    .from(t.intakeSources)
    .where(eq(t.intakeSources.clinicId, ctx.clinic.id))
    .orderBy(desc(t.intakeSources.createdAt));
}

/** Creates an inbound webhook and returns its signing secret, which is shown once. */
export async function createIntakeSource(ctx: Ctx, input: { name: string; source: string }) {
  authorize(ctx, "settings:manage");
  const data = z.object({ name: v.text(80), source: z.enum(LEAD_SOURCES, "required") }).parse(input);
  const secret = randomToken();
  return write(ctx, async (w) => {
    const [row] = await w.db
      .insert(t.intakeSources)
      .values({ ...data, clinicId: w.clinic.id, secretEncrypted: encrypt(secret) })
      .returning({ id: t.intakeSources.id });
    w.audit({ action: "webhook.created", entity: "intake_source", entityId: row?.id, changes: data });
    return { id: row!.id, secret };
  });
}

export async function setIntakeSourceActive(ctx: Ctx, id: string, isActive: boolean) {
  authorize(ctx, "settings:manage");
  return write(ctx, async (w) => {
    const [row] = await w.db
      .update(t.intakeSources)
      .set({ isActive })
      .where(and(eq(t.intakeSources.id, v.uuid.parse(id)), eq(t.intakeSources.clinicId, w.clinic.id)))
      .returning();
    if (!row) throw new AppError("not_found");
    w.audit({
      action: isActive ? "webhook.enabled" : "webhook.disabled",
      entity: "intake_source",
      entityId: id,
    });
  });
}

export const signWebhook = (secret: string, timestamp: string, body: string) =>
  `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;

/** Fields a website or ad platform may send. Owner, consent evidence and attribution rules stay ours. */
const webhookLead = z.object({
  name: z.string(),
  email: z.string().optional(),
  phone: z.string().optional(),
  interest: z.enum(LEAD_INTERESTS).optional(),
  message: z.string().optional(),
  campaign: z.string().optional(),
  sub_source: z.string().optional(),
  gclid: z.string().optional(),
  fbclid: z.string().optional(),
  external_id: z.string().optional(),
  locale: z.enum(["en", "es-ES"]).optional(),
  marketing_consent: z.boolean().optional(),
});

export type WebhookResult =
  { status: 201; leadId: string } | { status: 200 | 400 | 401 | 409; error: string };

/** Verifies the signature over the raw body before reading anything from it. */
export async function receiveWebhook(
  db: Database,
  input: { sourceId: string; signature: string | null; timestamp: string | null; body: string },
  request: RequestInfo,
  now = new Date(),
): Promise<WebhookResult> {
  const refused: WebhookResult = { status: 401, error: "invalid_signature" };
  if (!z.uuid().safeParse(input.sourceId).success || !input.signature || !input.timestamp) return refused;
  await consume(db, WEBHOOK_LIMIT, input.sourceId, now);
  const [row] = await db
    .select({ source: t.intakeSources, clinic: t.clinics })
    .from(t.intakeSources)
    .innerJoin(t.clinics, eq(t.clinics.id, t.intakeSources.clinicId))
    .where(and(eq(t.intakeSources.id, input.sourceId), eq(t.intakeSources.isActive, true)));
  if (!row) return refused;
  const age = Math.abs(now.getTime() / 1000 - Number(input.timestamp));
  if (!(age <= MAX_AGE_SECONDS)) return refused;
  if (
    !sameString(
      input.signature,
      signWebhook(decrypt(row.source.secretEncrypted), input.timestamp, input.body),
    )
  )
    return refused;

  const parsed = webhookLead.safeParse(safeJson(input.body));
  if (!parsed.success) return { status: 400, error: "invalid_body" };
  const { sub_source, external_id, locale, marketing_consent, ...fields } = parsed.data;
  const candidate = leadInput.safeParse({
    ...fields,
    subSource: sub_source,
    externalId: external_id,
    preferredLocale: locale ?? row.clinic.defaultLocale,
    marketingConsent: marketing_consent,
    source: row.source.source,
  });
  if (!candidate.success) return { status: 400, error: "invalid_body" };

  const ctx: Ctx = {
    db,
    clinic: row.clinic,
    actor: systemActor(`webhook:${row.source.name}`, ["leads:write"]),
    request,
    now: () => now,
  };
  try {
    return await write(ctx, async (w) => {
      const fresh = await w.db
        .insert(t.webhookDeliveries)
        .values({ sourceId: row.source.id, signature: input.signature! })
        .onConflictDoNothing()
        .returning();
      if (fresh.length === 0) return { status: 409, error: "already_received" };
      await w.db
        .update(t.intakeSources)
        .set({ lastUsedAt: now })
        .where(eq(t.intakeSources.id, row.source.id));
      const lead = await createLead(w, candidate.data);
      return { status: 201, leadId: lead.id };
    });
  } catch (error) {
    // The platform sent the same lead again under a new signature: acknowledge it, create nothing.
    if (pgError(error)?.constraint === "leads_external_uq") return { status: 200, error: "already_received" };
    throw error;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const CSV_COLUMNS = ["name", "phone", "email", "source", "campaign", "interest", "message"] as const;
export const CSV_MAX_ROWS = 1000;

// Excel on Spanish Windows saves "CSV (delimitado por comas)" as Windows-1252, not UTF-8.
function decodeCsv(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Imports leads row by row: good rows go in, bad ones come back with their line number and the reason. */
export async function importLeads(ctx: Ctx, bytes: Uint8Array) {
  authorize(ctx, "leads:write");
  if (bytes.length > 1_000_000) throw new AppError("csv_too_large", { max: CSV_MAX_ROWS });
  const csv = decodeCsv(bytes);
  if (csv.includes("�")) throw new AppError("csv_encoding");
  let records: Record<string, string>[];
  try {
    records = parse(csv, {
      bom: true,
      columns: (header: string[]) => header.map((h) => h.trim().toLowerCase()),
      delimiter: [",", ";"],
      skip_empty_lines: true,
      trim: true,
    });
  } catch {
    throw new AppError("csv_invalid");
  }
  if (records.length === 0 || !("name" in records[0]!)) throw new AppError("csv_invalid");
  if (records.length > CSV_MAX_ROWS) throw new AppError("csv_too_large", { max: CSV_MAX_ROWS });
  const errors: { line: number; field: string; code: string }[] = [];
  let imported = 0;
  for (const [index, record] of records.entries()) {
    const row = Object.fromEntries(CSV_COLUMNS.map((column) => [column, record[column] || undefined]));
    const candidate = leadInput.safeParse({
      ...row,
      source: row.source ?? "other",
      interest: row.interest ?? "other",
    });
    if (!candidate.success) {
      const issue = candidate.error.issues[0];
      errors.push({
        line: index + 2,
        field: String(issue?.path[0] ?? "name"),
        code: issue?.message ?? "invalid",
      });
      continue;
    }
    await createLead(ctx, candidate.data);
    imported++;
  }
  return { imported, errors };
}
