/** Expected failures. `code` is a key under `errors` in the message catalogues. */
export type ErrorCode =
  | "forbidden"
  | "not_found"
  | "invalid"
  | "conflict"
  | "duplicate_patient"
  | "chair_taken"
  | "professional_taken"
  | "time_does_not_exist"
  | "outside_hours"
  | "in_the_past"
  | "hygienist_not_allowed"
  | "professional_cannot_treat"
  | "dentist_required"
  | "plan_empty"
  | "plan_not_draft"
  | "plan_not_presented"
  | "plan_locked"
  | "plan_has_draft"
  | "plan_lines_pending"
  | "quote_still_valid"
  | "nothing_accepted"
  | "move_not_allowed"
  | "reason_required"
  | "lead_closed"
  | "visit_required"
  | "not_started_yet"
  | "status_not_allowed"
  | "has_live_visit"
  | "file_required"
  | "price_missing"
  | "tooth_required"
  | "tooth_invalid"
  | "tooth_not_applicable"
  | "surface_required"
  | "surface_invalid"
  | "insurer_exceeds_total"
  | "cash_limit"
  | "payment_cancelled"
  | "schedule_mismatch"
  | "bad_credentials"
  | "too_many_attempts"
  | "link_expired"
  | "email_taken"
  | "last_owner"
  | "cannot_change_self"
  | "scope_not_allowed"
  | "already_decided"
  | "csv_invalid"
  | "csv_encoding"
  | "csv_too_large"
  | "name_taken"
  | "record_number_taken";

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly params: Record<string, string | number> = {},
    /** Field the error belongs to, when there is one. */
    readonly field?: string,
  ) {
    super(code);
    this.name = "AppError";
  }
}

/** Postgres error behind a drizzle failure, if any. */
export function pgError(error: unknown): { code?: string; constraint?: string } | null {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ("code" in e && typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) {
      return e as { code?: string; constraint?: string };
    }
  }
  return null;
}
