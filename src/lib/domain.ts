/**
 * Domain vocabulary shared by the database, the services and the UI.
 * Values are stored in English; labels live in `messages/<locale>.json` under `enums`.
 */
export const LOCALES = ["en", "es-ES"] as const;
export type Locale = (typeof LOCALES)[number];

export const ROLES = [
  "owner",
  "manager",
  "dentist",
  "hygienist",
  "assistant",
  "receptionist",
  "coordinator",
  "external_dentist",
  "dpo",
] as const;
export type Role = (typeof ROLES)[number];

export const LEAD_SOURCES = [
  "referral",
  "google_organic",
  "google_business_profile",
  "google_ads",
  "meta_form",
  "meta_dm",
  "instagram",
  "tiktok",
  "doctoralia",
  "topdoctors",
  "insurer_network",
  "convenio",
  "walk_in",
  "phone",
  "web_form",
  "other",
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_STAGES = ["new", "contacted", "visit_booked", "attended", "converted", "lost"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

/** Coarse and non-diagnostic on purpose: a lead form must never collect symptoms. */
export const LEAD_INTERESTS = [
  "checkup",
  "implants",
  "orthodontics",
  "aesthetics",
  "children",
  "emergency",
  "second_opinion",
  "other",
] as const;
export type LeadInterest = (typeof LEAD_INTERESTS)[number];

export const LEAD_LOST_REASONS = [
  "unreachable",
  "price",
  "competitor",
  "no_show",
  "out_of_area",
  "duplicate",
  "spam",
  "other",
] as const;
export type LeadLostReason = (typeof LEAD_LOST_REASONS)[number];

export const PLAN_STAGES = [
  "draft",
  "presented",
  "negotiation",
  "accepted",
  "financing_pending",
  "in_treatment",
  "finished",
  "rejected",
  "expired",
] as const;
export type PlanStage = (typeof PLAN_STAGES)[number];

export const PLAN_LOST_REASONS = [
  "price",
  "competitor",
  "fear",
  "timing",
  "decision_maker_absent",
  "financing_refused",
  "insurer_not_covered",
  "moved_away",
  "clinical_contraindication",
  "other",
] as const;
export type PlanLostReason = (typeof PLAN_LOST_REASONS)[number];

export const VERSION_STATUSES = ["draft", "presented", "accepted", "superseded", "rejected"] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

export const CHANNELS = ["phone", "whatsapp", "email", "sms", "in_person"] as const;
export type Channel = (typeof CHANNELS)[number];

export const CONTACT_OUTCOMES = [
  "reached",
  "no_answer",
  "voicemail",
  "message_sent",
  "wrong_number",
  "call_back_later",
] as const;
export type ContactOutcome = (typeof CONTACT_OUTCOMES)[number];

export const SPECIALTIES = [
  "diagnosis",
  "prevention",
  "restorative",
  "endodontics",
  "periodontics",
  "surgery",
  "implants",
  "prosthetics",
  "orthodontics",
  "aesthetics",
  "paediatric",
] as const;
export type Specialty = (typeof SPECIALTIES)[number];

export const UNITS = [
  "tooth",
  "surface",
  "quadrant",
  "sextant",
  "arch",
  "mouth",
  "session",
  "treatment",
] as const;
export type Unit = (typeof UNITS)[number];

export const VAT_REGIMES = ["exempt_health", "standard_21"] as const;
export type VatRegime = (typeof VAT_REGIMES)[number];

export const APPOINTMENT_TYPES = [
  "first_visit_free",
  "first_visit_paid",
  "treatment",
  "recall",
  "emergency",
] as const;
export type AppointmentType = (typeof APPOINTMENT_TYPES)[number];
export const FIRST_VISIT_TYPES: readonly AppointmentType[] = ["first_visit_free", "first_visit_paid"];

export const APPOINTMENT_STATUSES = [
  "booked",
  "confirmed",
  "attended",
  "cancelled",
  "late_cancelled",
  "no_show",
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Why a visit was cancelled. Optional, chosen at the cancel; the database check lists the same values. */
export const CANCEL_REASONS = ["patient_request", "clinic", "illness", "work", "price", "other"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** When a person whose visit was cancelled would rather come back. Kept on the cancelled visit. */
export const DAY_PARTS = ["morning", "afternoon", "any"] as const;
export type DayPart = (typeof DAY_PARTS)[number];

export const TASK_STATUSES = ["open", "done", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const CADENCE_TRIGGERS = ["quote_presented", "lead_created", "no_show"] as const;
export type CadenceTrigger = (typeof CADENCE_TRIGGERS)[number];

export const RECALL_TYPES = [
  "hygiene",
  "perio_maintenance",
  "implant_review",
  "ortho_retention",
  "child_checkup",
] as const;
export type RecallType = (typeof RECALL_TYPES)[number];

export const PAYMENT_METHODS = ["card", "cash", "transfer", "bizum", "direct_debit", "financing"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const FINANCING_STATUSES = ["requested", "approved", "refused", "cancelled"] as const;
export type FinancingStatus = (typeof FINANCING_STATUSES)[number];

export const CONSENT_KINDS = [
  "marketing_email",
  "marketing_sms",
  "marketing_whatsapp",
  "marketing_call",
] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

export const PATIENT_STATUSES = ["active", "lapsed", "archived"] as const;
export type PatientStatus = (typeof PATIENT_STATUSES)[number];

export const NOTE_KINDS = ["commercial", "clinical"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export const DRAFT_KINDS = ["lead", "task", "message", "stage_change"] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];
export const DRAFT_STATUSES = ["pending", "approved", "rejected"] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export const API_SCOPES = [
  "leads:read",
  "leads:write",
  "patients:read-basic",
  "patients:read-contact",
  "plans:read",
  "appointments:read",
  "tasks:read",
  "tasks:write",
  "notes:read-commercial",
  "kpis:read",
  "drafts:write",
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const VALUE_BANDS = ["under_300", "from_300", "from_1500", "over_5000"] as const;
export type ValueBand = (typeof VALUE_BANDS)[number];
