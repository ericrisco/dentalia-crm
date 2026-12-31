import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { v7 as uuidv7 } from "uuid";
import * as d from "@/lib/domain";

/*
 * Conventions
 * - Every business table carries `clinic_id`. References between business tables are composite
 *   (clinic_id, id), so the database itself refuses a row that points into another clinic.
 * - Money is integer cents. Calendar dates are `date`; instants are `timestamptz`.
 * - Triggers that drizzle-kit cannot express live in `drizzle/*_guards.sql`: the audit log and consents are
 *   append-only, presented quote versions are frozen, and chairs/professionals cannot be double-booked.
 */

const id = () => uuid("id").primaryKey().$defaultFn(uuidv7);
const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => instant("created_at").notNull().defaultNow();
const updatedAt = () =>
  instant("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const day = (name: string) => date(name, { mode: "string" });

type Col = AnyPgColumn;
/** Foreign key that also pins the clinic, so rows can never reference another tenant. */
const tenantFk = (name: string, clinic: Col, column: Col, target: () => { clinicId: Col; id: Col }) => {
  const t = target();
  return foreignKey({ name, columns: [clinic, column], foreignColumns: [t.clinicId, t.id] });
};

// ───────────────────────────────────────────────────────────── clinic, people and access

export const clinics = pgTable("clinics", {
  id: id(),
  name: text("name").notNull(),
  legalName: text("legal_name").notNull(),
  taxId: text("tax_id").notNull(),
  address: text("address").notNull(),
  city: text("city").notNull(),
  phone: text("phone").notNull(),
  email: text("email").notNull(),
  sanitaryRegistry: text("sanitary_registry").notNull().default(""),
  timezone: text("timezone").notNull().default("Europe/Madrid"),
  currency: text("currency").notNull().default("EUR"),
  country: text("country").notNull().default("ES"),
  defaultLocale: text("default_locale", { enum: d.LOCALES }).notNull().default("es-ES"),
  opensAt: text("opens_at").notNull().default("09:00"),
  closesAt: text("closes_at").notNull().default("20:00"),
  /** Minutes a new lead may wait before it shows as late. */
  leadSlaMinutes: integer("lead_sla_minutes").notNull().default(15),
  quoteValidityDays: integer("quote_validity_days").notNull().default(90),
  firstVisitMaxDays: integer("first_visit_max_days").notNull().default(4),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const users = pgTable(
  "users",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash"),
    locale: text("locale", { enum: d.LOCALES }).notNull().default("es-ES"),
    /** Professional registration number, printed on quotes for the responsible dentist. */
    licenceNumber: text("licence_number"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("users_email_uq").on(sql`lower(${t.email})`),
    unique("users_tenant_uq").on(t.clinicId, t.id),
  ],
);

export const userRoles = pgTable(
  "user_roles",
  {
    clinicId: uuid("clinic_id").notNull(),
    userId: uuid("user_id").notNull(),
    role: text("role", { enum: d.ROLES }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.role] }),
    tenantFk("user_roles_user_fk", t.clinicId, t.userId, () => users),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 of the opaque cookie value. The cookie itself is never stored. */
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    lastSeenAt: instant("last_seen_at").notNull().defaultNow(),
    expiresAt: instant("expires_at").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const passwordResets = pgTable("password_resets", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
  expiresAt: instant("expires_at").notNull(),
  usedAt: instant("used_at"),
});

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    email: text("email").notNull(),
    name: text("name").notNull(),
    roles: text("roles", { enum: d.ROLES }).array().notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by").notNull(),
    createdAt: createdAt(),
    expiresAt: instant("expires_at").notNull(),
    acceptedAt: instant("accepted_at"),
    revokedAt: instant("revoked_at"),
  },
  (t) => [tenantFk("invitations_inviter_fk", t.clinicId, t.invitedBy, () => users)],
);

/** Fixed-window counters. Keys are hashed, so no email or IP is stored in clear. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: instant("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

export const chairs = pgTable(
  "chairs",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    name: text("name").notNull(),
    /** Where the chair shows in every list, 1 first. The clinic sets it in Settings > Rooms. */
    position: integer("position").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [unique("chairs_tenant_uq").on(t.clinicId, t.id), unique("chairs_name_uq").on(t.clinicId, t.name)],
);

// ───────────────────────────────────────────────────────────── catalogue and prices

export const insurers = pgTable(
  "insurers",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    name: text("name").notNull(),
    planName: text("plan_name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("insurers_tenant_uq").on(t.clinicId, t.id),
    unique("insurers_name_uq").on(t.clinicId, t.name, t.planName),
  ],
);

export const procedures = pgTable(
  "procedures",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    code: text("code").notNull(),
    nameEn: text("name_en").notNull(),
    nameEs: text("name_es").notNull(),
    specialty: text("specialty", { enum: d.SPECIALTIES }).notNull(),
    unit: text("unit", { enum: d.UNITS }).notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    sessions: integer("sessions").notNull().default(1),
    /** Whether a hygienist may perform it (Spain: hygiene acts only). */
    hygienistAllowed: boolean("hygienist_allowed").notNull().default(false),
    labRequired: boolean("lab_required").notNull().default(false),
    vatRegime: text("vat_regime", { enum: d.VAT_REGIMES }).notNull().default("exempt_health"),
    recallType: text("recall_type", { enum: d.RECALL_TYPES }),
    recallMonths: integer("recall_months"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("procedures_tenant_uq").on(t.clinicId, t.id),
    unique("procedures_code_uq").on(t.clinicId, t.code),
    check("procedures_duration_ck", sql`${t.durationMinutes} between 5 and 480`),
  ],
);

export const priceLists = pgTable(
  "price_lists",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    name: text("name").notNull(),
    /** Null means the clinic's private tariff. */
    insurerId: uuid("insurer_id"),
    validFrom: day("valid_from").notNull(),
    validTo: day("valid_to"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    unique("price_lists_tenant_uq").on(t.clinicId, t.id),
    tenantFk("price_lists_insurer_fk", t.clinicId, t.insurerId, () => insurers),
  ],
);

export const priceListItems = pgTable(
  "price_list_items",
  {
    clinicId: uuid("clinic_id").notNull(),
    priceListId: uuid("price_list_id").notNull(),
    procedureId: uuid("procedure_id").notNull(),
    /** What the patient pays. Zero with `included` means the insurer covers it. */
    priceCents: integer("price_cents").notNull(),
    included: boolean("included").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.priceListId, t.procedureId] }),
    tenantFk("price_list_items_list_fk", t.clinicId, t.priceListId, () => priceLists),
    tenantFk("price_list_items_procedure_fk", t.clinicId, t.procedureId, () => procedures),
    check("price_list_items_price_ck", sql`${t.priceCents} >= 0`),
  ],
);

// ───────────────────────────────────────────────────────────── patients and leads

export const patients = pgTable(
  "patients",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    birthDate: day("birth_date"),
    email: text("email"),
    phone: text("phone"),
    /** Digits only, with country code. Used for duplicate detection. */
    phoneNormalized: text("phone_normalized"),
    address: text("address"),
    city: text("city"),
    postalCode: text("postal_code"),
    /** Keyed hash of the national ID: it detects duplicates without storing the document number. */
    nationalIdHash: text("national_id_hash"),
    preferredChannel: text("preferred_channel", { enum: d.CHANNELS }).notNull().default("phone"),
    preferredLocale: text("preferred_locale", { enum: d.LOCALES }).notNull().default("es-ES"),
    source: text("source", { enum: d.LEAD_SOURCES }).notNull().default("other"),
    campaign: text("campaign"),
    referrerPatientId: uuid("referrer_patient_id"),
    guarantorPatientId: uuid("guarantor_patient_id"),
    insurerId: uuid("insurer_id"),
    policyNumber: text("policy_number"),
    coverageValidTo: day("coverage_valid_to"),
    /** Visible to every role: safety information without clinical detail, e.g. "allergy: see record". */
    safetyAlert: text("safety_alert"),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    pmsSystem: text("pms_system"),
    pmsPatientId: text("pms_patient_id"),
    status: text("status", { enum: d.PATIENT_STATUSES }).notNull().default("active"),
    noShowCount: integer("no_show_count").notNull().default(0),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("patients_tenant_uq").on(t.clinicId, t.id),
    index("patients_name_idx").on(t.clinicId, t.lastName, t.firstName),
    index("patients_phone_idx").on(t.clinicId, t.phoneNormalized),
    index("patients_email_idx").on(t.clinicId, sql`lower(${t.email})`),
    uniqueIndex("patients_pms_uq")
      .on(t.clinicId, t.pmsSystem, t.pmsPatientId)
      .where(sql`${t.pmsPatientId} is not null`),
    foreignKey({
      name: "patients_referrer_fk",
      columns: [t.clinicId, t.referrerPatientId],
      foreignColumns: [t.clinicId, t.id],
    }),
    foreignKey({
      name: "patients_guarantor_fk",
      columns: [t.clinicId, t.guarantorPatientId],
      foreignColumns: [t.clinicId, t.id],
    }),
    tenantFk("patients_insurer_fk", t.clinicId, t.insurerId, () => insurers),
  ],
);

/** Append-only. The latest row per kind is the current state; the history is the evidence. */
export const patientConsents = pgTable(
  "patient_consents",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    patientId: uuid("patient_id").notNull(),
    kind: text("kind", { enum: d.CONSENT_KINDS }).notNull(),
    granted: boolean("granted").notNull(),
    /** Exact wording the person was shown. */
    wording: text("wording").notNull(),
    channel: text("channel", { enum: d.CHANNELS }).notNull(),
    recordedBy: uuid("recorded_by"),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (t) => [
    tenantFk("patient_consents_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("patient_consents_user_fk", t.clinicId, t.recordedBy, () => users),
    index("patient_consents_idx").on(t.patientId, t.kind, t.recordedAt),
  ],
);

export const leads = pgTable(
  "leads",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    phoneNormalized: text("phone_normalized"),
    source: text("source", { enum: d.LEAD_SOURCES }).notNull(),
    subSource: text("sub_source"),
    campaign: text("campaign"),
    gclid: text("gclid"),
    fbclid: text("fbclid"),
    referrerPatientId: uuid("referrer_patient_id"),
    interest: text("interest", { enum: d.LEAD_INTERESTS }).notNull().default("other"),
    /** Free text written by the person. Untrusted: escaped in the UI, flagged for agents. */
    message: text("message"),
    preferredLocale: text("preferred_locale", { enum: d.LOCALES }).notNull().default("es-ES"),
    marketingConsent: boolean("marketing_consent").notNull().default(false),
    ownerId: uuid("owner_id"),
    stage: text("stage", { enum: d.LEAD_STAGES }).notNull().default("new"),
    stageChangedAt: instant("stage_changed_at").notNull().defaultNow(),
    firstResponseAt: instant("first_response_at"),
    lostReason: text("lost_reason", { enum: d.LEAD_LOST_REASONS }),
    lostNote: text("lost_note"),
    patientId: uuid("patient_id"),
    convertedAt: instant("converted_at"),
    externalId: text("external_id"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("leads_tenant_uq").on(t.clinicId, t.id),
    tenantFk("leads_owner_fk", t.clinicId, t.ownerId, () => users),
    tenantFk("leads_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("leads_referrer_fk", t.clinicId, t.referrerPatientId, () => patients),
    index("leads_stage_idx").on(t.clinicId, t.stage, t.createdAt),
    index("leads_phone_idx").on(t.clinicId, t.phoneNormalized),
    uniqueIndex("leads_external_uq")
      .on(t.clinicId, t.source, t.externalId)
      .where(sql`${t.externalId} is not null`),
    check("leads_lost_ck", sql`(${t.stage} = 'lost') = (${t.lostReason} is not null)`),
  ],
);

export const contactAttempts = pgTable(
  "contact_attempts",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    leadId: uuid("lead_id"),
    patientId: uuid("patient_id"),
    channel: text("channel", { enum: d.CHANNELS }).notNull(),
    direction: text("direction", { enum: ["inbound", "outbound"] }).notNull(),
    outcome: text("outcome", { enum: d.CONTACT_OUTCOMES }).notNull(),
    note: text("note"),
    userId: uuid("user_id"),
    occurredAt: instant("occurred_at").notNull().defaultNow(),
  },
  (t) => [
    tenantFk("contact_attempts_lead_fk", t.clinicId, t.leadId, () => leads),
    tenantFk("contact_attempts_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("contact_attempts_user_fk", t.clinicId, t.userId, () => users),
    index("contact_attempts_lead_idx").on(t.leadId, t.occurredAt),
    check("contact_attempts_subject_ck", sql`num_nonnulls(${t.leadId}, ${t.patientId}) >= 1`),
  ],
);

/** An inbound webhook endpoint. The signing secret is encrypted with APP_SECRET. */
export const intakeSources = pgTable(
  "intake_sources",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    name: text("name").notNull(),
    source: text("source", { enum: d.LEAD_SOURCES }).notNull(),
    secretEncrypted: text("secret_encrypted").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    lastUsedAt: instant("last_used_at"),
    createdAt: createdAt(),
  },
  (t) => [unique("intake_sources_tenant_uq").on(t.clinicId, t.id)],
);

/** Signatures already accepted, so a captured webhook call cannot be replayed. */
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    sourceId: uuid("source_id")
      .notNull()
      .references(() => intakeSources.id),
    signature: text("signature").notNull(),
    receivedAt: instant("received_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.signature] })],
);

// ───────────────────────────────────────────────────────────── treatment plans and quotes

export const treatmentPlans = pgTable(
  "treatment_plans",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    /** Human reference printed on the quote, sequential per clinic: P-0042. */
    number: integer("number").notNull(),
    patientId: uuid("patient_id").notNull(),
    leadId: uuid("lead_id"),
    title: text("title").notNull(),
    dentistId: uuid("dentist_id").notNull(),
    /** Treatment coordinator who presents and follows up. */
    presenterId: uuid("presenter_id"),
    stage: text("stage", { enum: d.PLAN_STAGES }).notNull().default("draft"),
    stageChangedAt: instant("stage_changed_at").notNull().defaultNow(),
    /** Patient total of the active alternative of the current version. */
    totalCents: integer("total_cents").notNull().default(0),
    acceptedCents: integer("accepted_cents"),
    presentedAt: instant("presented_at"),
    acceptedAt: instant("accepted_at"),
    startedAt: instant("started_at"),
    finishedAt: instant("finished_at"),
    closedAt: instant("closed_at"),
    objection: text("objection", { enum: d.PLAN_LOST_REASONS }),
    decisionMakerPresent: boolean("decision_maker_present"),
    nextFollowupOn: day("next_followup_on"),
    lostReason: text("lost_reason", { enum: d.PLAN_LOST_REASONS }),
    lostNote: text("lost_note"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("treatment_plans_tenant_uq").on(t.clinicId, t.id),
    unique("treatment_plans_number_uq").on(t.clinicId, t.number),
    tenantFk("treatment_plans_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("treatment_plans_lead_fk", t.clinicId, t.leadId, () => leads),
    tenantFk("treatment_plans_dentist_fk", t.clinicId, t.dentistId, () => users),
    tenantFk("treatment_plans_presenter_fk", t.clinicId, t.presenterId, () => users),
    index("treatment_plans_stage_idx").on(t.clinicId, t.stage),
    index("treatment_plans_patient_idx").on(t.patientId),
    check("treatment_plans_lost_ck", sql`${t.stage} <> 'rejected' or ${t.lostReason} is not null`),
  ],
);

export const planVersions = pgTable(
  "plan_versions",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    planId: uuid("plan_id").notNull(),
    version: integer("version").notNull(),
    status: text("status", { enum: d.VERSION_STATUSES }).notNull().default("draft"),
    validUntil: day("valid_until"),
    paymentTerms: text("payment_terms"),
    presentedAt: instant("presented_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("plan_versions_tenant_uq").on(t.clinicId, t.id),
    unique("plan_versions_number_uq").on(t.planId, t.version),
    tenantFk("plan_versions_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    uniqueIndex("plan_versions_one_draft_uq")
      .on(t.planId)
      .where(sql`${t.status} = 'draft'`),
  ],
);

export const planAlternatives = pgTable(
  "plan_alternatives",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    versionId: uuid("version_id").notNull(),
    /** A, B, C… */
    label: text("label").notNull(),
    title: text("title").notNull(),
    isActive: boolean("is_active").notNull().default(false),
  },
  (t) => [
    unique("plan_alternatives_tenant_uq").on(t.clinicId, t.id),
    unique("plan_alternatives_label_uq").on(t.versionId, t.label),
    tenantFk("plan_alternatives_version_fk", t.clinicId, t.versionId, () => planVersions),
    uniqueIndex("plan_alternatives_active_uq")
      .on(t.versionId)
      .where(sql`${t.isActive}`),
  ],
);

export const planPhases = pgTable(
  "plan_phases",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    alternativeId: uuid("alternative_id").notNull(),
    position: integer("position").notNull(),
    name: text("name").notNull(),
  },
  (t) => [
    unique("plan_phases_tenant_uq").on(t.clinicId, t.id),
    unique("plan_phases_position_uq").on(t.alternativeId, t.position),
    tenantFk("plan_phases_alternative_fk", t.clinicId, t.alternativeId, () => planAlternatives),
  ],
);

export const planLines = pgTable(
  "plan_lines",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    phaseId: uuid("phase_id").notNull(),
    position: integer("position").notNull(),
    procedureId: uuid("procedure_id").notNull(),
    priceListId: uuid("price_list_id"),
    /** Copied from the catalogue, so later catalogue edits never change a quote. */
    code: text("code").notNull(),
    nameEn: text("name_en").notNull(),
    nameEs: text("name_es").notNull(),
    unit: text("unit", { enum: d.UNITS }).notNull(),
    vatRegime: text("vat_regime", { enum: d.VAT_REGIMES }).notNull(),
    tooth: integer("tooth"),
    surfaces: text("surfaces")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    quantity: integer("quantity").notNull().default(1),
    unitPriceCents: integer("unit_price_cents").notNull(),
    /** Discount in basis points: 1000 = 10 %. */
    discountBps: integer("discount_bps").notNull().default(0),
    /** Part of the line the insurer pays. */
    insurerCents: integer("insurer_cents").notNull().default(0),
    /** Patient part after discount. Computed on the server, never sent by the client. */
    totalCents: integer("total_cents").notNull(),
    decision: text("decision", { enum: ["pending", "accepted", "declined"] })
      .notNull()
      .default("pending"),
    doneAt: instant("done_at"),
    doneBy: uuid("done_by"),
    /** The line of an earlier version this one was copied from, so work done there reaches the copy. */
    originLineId: uuid("origin_line_id"),
  },
  (t) => [
    unique("plan_lines_tenant_uq").on(t.clinicId, t.id),
    tenantFk("plan_lines_phase_fk", t.clinicId, t.phaseId, () => planPhases),
    tenantFk("plan_lines_procedure_fk", t.clinicId, t.procedureId, () => procedures),
    tenantFk("plan_lines_price_list_fk", t.clinicId, t.priceListId, () => priceLists),
    tenantFk("plan_lines_done_by_fk", t.clinicId, t.doneBy, () => users),
    tenantFk("plan_lines_origin_fk", t.clinicId, t.originLineId, (): { clinicId: Col; id: Col } => planLines),
    index("plan_lines_phase_idx").on(t.phaseId, t.position),
    check("plan_lines_quantity_ck", sql`${t.quantity} between 1 and 99`),
    check("plan_lines_discount_ck", sql`${t.discountBps} between 0 and 10000`),
    check(
      "plan_lines_money_ck",
      sql`${t.unitPriceCents} >= 0 and ${t.insurerCents} >= 0 and ${t.totalCents} >= 0`,
    ),
  ],
);

export const planAcceptances = pgTable(
  "plan_acceptances",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    planId: uuid("plan_id").notNull(),
    versionId: uuid("version_id").notNull().unique(),
    alternativeId: uuid("alternative_id").notNull(),
    acceptedCents: integer("accepted_cents").notNull(),
    isPartial: boolean("is_partial").notNull(),
    evidence: text("evidence", {
      enum: ["signature_on_paper", "checkbox_in_clinic", "email_reply", "deposit_paid"],
    }).notNull(),
    channel: text("channel", { enum: d.CHANNELS }).notNull(),
    signerName: text("signer_name").notNull(),
    acceptedAt: instant("accepted_at").notNull(),
    recordedBy: uuid("recorded_by").notNull(),
  },
  (t) => [
    tenantFk("plan_acceptances_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    tenantFk("plan_acceptances_version_fk", t.clinicId, t.versionId, () => planVersions),
    tenantFk("plan_acceptances_alternative_fk", t.clinicId, t.alternativeId, () => planAlternatives),
    tenantFk("plan_acceptances_user_fk", t.clinicId, t.recordedBy, () => users),
  ],
);

export const paymentScheduleItems = pgTable(
  "payment_schedule_items",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    planId: uuid("plan_id").notNull(),
    phaseId: uuid("phase_id"),
    label: text("label").notNull(),
    amountCents: integer("amount_cents").notNull(),
    dueOn: day("due_on").notNull(),
  },
  (t) => [
    tenantFk("payment_schedule_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    tenantFk("payment_schedule_phase_fk", t.clinicId, t.phaseId, () => planPhases),
    check("payment_schedule_amount_ck", sql`${t.amountCents} > 0`),
  ],
);

/** Money received. Not a tax invoice: Dentalia CRM does not issue invoices. */
export const payments = pgTable(
  "payments",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    patientId: uuid("patient_id").notNull(),
    planId: uuid("plan_id"),
    method: text("method", { enum: d.PAYMENT_METHODS }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    receivedOn: day("received_on").notNull(),
    note: text("note"),
    recordedBy: uuid("recorded_by").notNull(),
    createdAt: createdAt(),
    /** A payment recorded by mistake stays on record, cancelled, and no longer counts as paid. */
    cancelledAt: instant("cancelled_at"),
    cancelledBy: uuid("cancelled_by"),
    cancelReason: text("cancel_reason"),
  },
  (t) => [
    tenantFk("payments_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("payments_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    tenantFk("payments_user_fk", t.clinicId, t.recordedBy, () => users),
    tenantFk("payments_cancelled_by_fk", t.clinicId, t.cancelledBy, () => users),
    index("payments_plan_idx").on(t.planId),
    index("payments_received_idx").on(t.clinicId, t.receivedOn),
    check("payments_amount_ck", sql`${t.amountCents} > 0`),
    check(
      "payments_cancel_ck",
      sql`(${t.cancelledAt} is null and ${t.cancelledBy} is null and ${t.cancelReason} is null) or (${t.cancelledAt} is not null and ${t.cancelledBy} is not null and ${t.cancelReason} is not null)`,
    ),
  ],
);

export const financingContracts = pgTable(
  "financing_contracts",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    planId: uuid("plan_id").notNull(),
    lender: text("lender").notNull(),
    contractNumber: text("contract_number"),
    amountCents: integer("amount_cents").notNull(),
    termMonths: integer("term_months").notNull(),
    status: text("status", { enum: d.FINANCING_STATUSES }).notNull().default("requested"),
    /** Linked credit (Ley 16/2011 art. 29): if treatment stops, the loan is affected. */
    linkedCredit: boolean("linked_credit").notNull().default(true),
    clinicFeeBps: integer("clinic_fee_bps").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("financing_tenant_uq").on(t.clinicId, t.id),
    tenantFk("financing_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    check("financing_amount_ck", sql`${t.amountCents} > 0 and ${t.termMonths} between 1 and 120`),
  ],
);

// ───────────────────────────────────────────────────────────── agenda, tasks and recall

export const appointments = pgTable(
  "appointments",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    patientId: uuid("patient_id"),
    leadId: uuid("lead_id"),
    planId: uuid("plan_id"),
    chairId: uuid("chair_id").notNull(),
    professionalId: uuid("professional_id").notNull(),
    procedureId: uuid("procedure_id"),
    type: text("type", { enum: d.APPOINTMENT_TYPES }).notNull(),
    status: text("status", { enum: d.APPOINTMENT_STATUSES }).notNull().default("booked"),
    startsAt: instant("starts_at").notNull(),
    endsAt: instant("ends_at").notNull(),
    bookedAt: instant("booked_at").notNull().defaultNow(),
    /** Logistics only ("asks for a morning slot"). Clinical detail belongs in a clinical note. */
    note: text("note"),
    /** Why it was cancelled, when reception said so. Only on a cancelled visit. */
    cancelReason: text("cancel_reason", { enum: d.CANCEL_REASONS }),
    /** Part of the day that suits a person whose visit was cancelled, chosen when the call to rebook is left. */
    preferredDayPart: text("preferred_day_part", { enum: d.DAY_PARTS }),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("appointments_tenant_uq").on(t.clinicId, t.id),
    tenantFk("appointments_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("appointments_lead_fk", t.clinicId, t.leadId, () => leads),
    tenantFk("appointments_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    tenantFk("appointments_chair_fk", t.clinicId, t.chairId, () => chairs),
    tenantFk("appointments_professional_fk", t.clinicId, t.professionalId, () => users),
    tenantFk("appointments_procedure_fk", t.clinicId, t.procedureId, () => procedures),
    index("appointments_start_idx").on(t.clinicId, t.startsAt),
    index("appointments_patient_idx").on(t.patientId, t.startsAt),
    check("appointments_subject_ck", sql`num_nonnulls(${t.patientId}, ${t.leadId}) >= 1`),
    check("appointments_range_ck", sql`${t.endsAt} > ${t.startsAt}`),
    check(
      "appointments_cancel_reason_ck",
      sql`${t.cancelReason} is null or (${t.status} in ('cancelled', 'late_cancelled') and ${t.cancelReason} in (${sql.raw(d.CANCEL_REASONS.map((r) => `'${r}'`).join(", "))}))`,
    ),
    check(
      "appointments_day_part_ck",
      sql`${t.preferredDayPart} is null or (${t.preferredDayPart} in ('morning', 'afternoon', 'any') and ${t.status} in ('cancelled', 'late_cancelled'))`,
    ),
  ],
);

export const cadenceTemplates = pgTable(
  "cadence_templates",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    trigger: text("trigger", { enum: d.CADENCE_TRIGGERS }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    /** Move tasks that fall on a weekend to the following Monday. */
    skipWeekends: boolean("skip_weekends").notNull().default(true),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("cadence_templates_tenant_uq").on(t.clinicId, t.id),
    unique("cadence_trigger_uq").on(t.clinicId, t.trigger),
  ],
);

export const cadenceSteps = pgTable(
  "cadence_steps",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    templateId: uuid("template_id").notNull(),
    offsetDays: integer("offset_days").notNull(),
    channel: text("channel", { enum: d.CHANNELS }).notNull(),
    title: text("title").notNull(),
    assigneeRole: text("assignee_role", { enum: d.ROLES }).notNull(),
  },
  (t) => [
    tenantFk("cadence_steps_template_fk", t.clinicId, t.templateId, () => cadenceTemplates),
    unique("cadence_steps_offset_uq").on(t.templateId, t.offsetDays),
    check("cadence_steps_offset_ck", sql`${t.offsetDays} between 0 and 365`),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    title: text("title").notNull(),
    detail: text("detail"),
    channel: text("channel", { enum: d.CHANNELS }),
    dueOn: day("due_on").notNull(),
    status: text("status", { enum: d.TASK_STATUSES }).notNull().default("open"),
    /** A task belongs to a person or to a role queue, so staff changes lose nothing. */
    assigneeId: uuid("assignee_id"),
    assigneeRole: text("assignee_role", { enum: d.ROLES }),
    leadId: uuid("lead_id"),
    patientId: uuid("patient_id"),
    planId: uuid("plan_id"),
    appointmentId: uuid("appointment_id"),
    cadenceTrigger: text("cadence_trigger", { enum: d.CADENCE_TRIGGERS }),
    outcome: text("outcome"),
    completedAt: instant("completed_at"),
    completedBy: uuid("completed_by"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("tasks_tenant_uq").on(t.clinicId, t.id),
    tenantFk("tasks_assignee_fk", t.clinicId, t.assigneeId, () => users),
    tenantFk("tasks_lead_fk", t.clinicId, t.leadId, () => leads),
    tenantFk("tasks_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("tasks_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    tenantFk("tasks_appointment_fk", t.clinicId, t.appointmentId, () => appointments),
    index("tasks_queue_idx").on(t.clinicId, t.status, t.dueOn),
    check("tasks_owner_ck", sql`num_nonnulls(${t.assigneeId}, ${t.assigneeRole}) >= 1`),
  ],
);

export const recallSchedules = pgTable(
  "recall_schedules",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    patientId: uuid("patient_id").notNull(),
    type: text("type", { enum: d.RECALL_TYPES }).notNull(),
    intervalMonths: integer("interval_months").notNull(),
    dueOn: day("due_on").notNull(),
    lastVisitOn: day("last_visit_on"),
    lastContactAt: instant("last_contact_at"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("recall_tenant_uq").on(t.clinicId, t.id),
    unique("recall_patient_type_uq").on(t.patientId, t.type),
    tenantFk("recall_patient_fk", t.clinicId, t.patientId, () => patients),
    index("recall_due_idx").on(t.clinicId, t.dueOn),
    check("recall_interval_ck", sql`${t.intervalMonths} between 1 and 60`),
  ],
);

// ───────────────────────────────────────────────────────────── notes, timeline and audit

export const notes = pgTable(
  "notes",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    patientId: uuid("patient_id"),
    leadId: uuid("lead_id"),
    planId: uuid("plan_id"),
    kind: text("kind", { enum: d.NOTE_KINDS }).notNull(),
    body: text("body").notNull(),
    /** Ley 41/2002: a professional may withhold subjective annotations from the patient's copy. */
    isSubjective: boolean("is_subjective").notNull().default(false),
    authorId: uuid("author_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("notes_tenant_uq").on(t.clinicId, t.id),
    tenantFk("notes_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("notes_lead_fk", t.clinicId, t.leadId, () => leads),
    tenantFk("notes_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    tenantFk("notes_author_fk", t.clinicId, t.authorId, () => users),
    index("notes_patient_idx").on(t.patientId, t.createdAt),
    check("notes_subject_ck", sql`num_nonnulls(${t.patientId}, ${t.leadId}) >= 1`),
    check("notes_clinical_ck", sql`${t.kind} <> 'clinical' or ${t.patientId} is not null`),
  ],
);

/** Commercial timeline. Clinical notes never produce a row here. */
export const activities = pgTable(
  "activities",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    patientId: uuid("patient_id"),
    leadId: uuid("lead_id"),
    planId: uuid("plan_id"),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, string | number | boolean | null>>().notNull().default({}),
    actorId: uuid("actor_id"),
    /** Set when an AI agent proposed the change that a person approved. */
    viaAgent: boolean("via_agent").notNull().default(false),
    occurredAt: instant("occurred_at").notNull().defaultNow(),
  },
  (t) => [
    tenantFk("activities_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("activities_lead_fk", t.clinicId, t.leadId, () => leads),
    tenantFk("activities_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    tenantFk("activities_actor_fk", t.clinicId, t.actorId, () => users),
    index("activities_patient_idx").on(t.patientId, t.occurredAt),
    index("activities_lead_idx").on(t.leadId, t.occurredAt),
    index("activities_plan_idx").on(t.planId, t.occurredAt),
  ],
);

/** Append-only and hash-chained per clinic. See src/server/audit.ts. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    seq: bigint("seq", { mode: "number" }).notNull(),
    at: instant("at").notNull(),
    actorType: text("actor_type", { enum: ["user", "agent", "system"] }).notNull(),
    actorId: uuid("actor_id"),
    tokenId: uuid("token_id"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    patientId: uuid("patient_id"),
    changes: jsonb("changes").$type<Record<string, unknown>>().notNull().default({}),
    reason: text("reason"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    requestId: text("request_id"),
    prevHash: text("prev_hash").notNull(),
    hash: text("hash").notNull(),
  },
  (t) => [
    unique("audit_log_seq_uq").on(t.clinicId, t.seq),
    index("audit_log_at_idx").on(t.clinicId, t.at),
    index("audit_log_patient_idx").on(t.patientId, t.at),
  ],
);

// ───────────────────────────────────────────────────────────── agents and marketing

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    /** The token never grants more than this person's role allows. */
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    /** First characters, to recognise the token in a list. */
    prefix: text("prefix").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    scopes: text("scopes", { enum: d.API_SCOPES }).array().notNull(),
    expiresAt: instant("expires_at").notNull(),
    lastUsedAt: instant("last_used_at"),
    revokedAt: instant("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("api_tokens_tenant_uq").on(t.clinicId, t.id),
    tenantFk("api_tokens_user_fk", t.clinicId, t.userId, () => users),
  ],
);

export const agentDrafts = pgTable(
  "agent_drafts",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull(),
    tokenId: uuid("token_id").notNull(),
    kind: text("kind", { enum: d.DRAFT_KINDS }).notNull(),
    summary: text("summary").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    leadId: uuid("lead_id"),
    patientId: uuid("patient_id"),
    planId: uuid("plan_id"),
    status: text("status", { enum: d.DRAFT_STATUSES }).notNull().default("pending"),
    editedByHuman: boolean("edited_by_human").notNull().default(false),
    decidedBy: uuid("decided_by"),
    decidedAt: instant("decided_at"),
    decisionNote: text("decision_note"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("agent_drafts_tenant_uq").on(t.clinicId, t.id),
    tenantFk("agent_drafts_token_fk", t.clinicId, t.tokenId, () => apiTokens),
    tenantFk("agent_drafts_lead_fk", t.clinicId, t.leadId, () => leads),
    tenantFk("agent_drafts_patient_fk", t.clinicId, t.patientId, () => patients),
    tenantFk("agent_drafts_plan_fk", t.clinicId, t.planId, () => treatmentPlans),
    tenantFk("agent_drafts_decider_fk", t.clinicId, t.decidedBy, () => users),
    index("agent_drafts_status_idx").on(t.clinicId, t.status, t.createdAt),
    check("agent_drafts_decision_ck", sql`(${t.status} = 'pending') = (${t.decidedBy} is null)`),
  ],
);

export const marketingSpend = pgTable(
  "marketing_spend",
  {
    id: id(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id),
    source: text("source", { enum: d.LEAD_SOURCES }).notNull(),
    /** First day of the month the spend belongs to. */
    month: day("month").notNull(),
    amountCents: integer("amount_cents").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("marketing_spend_uq").on(t.clinicId, t.source, t.month),
    check("marketing_spend_amount_ck", sql`${t.amountCents} >= 0`),
  ],
);
