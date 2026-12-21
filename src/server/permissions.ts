import { type ApiScope, type Role } from "@/lib/domain";

/**
 * Role x permission matrix. Legal floor (Ley 41/2002 art. 16): administrative and commercial roles never
 * read clinical notes, and owning the clinic is not a clinical role. A dentist who owns the clinic holds
 * both roles. Change this table and `tests/unit/permissions.test.ts` together.
 */
export const PERMISSIONS = [
  "leads:read",
  "leads:write",
  "patients:read",
  "patients:write",
  "patients:export",
  "consents:write",
  "plans:read",
  "plans:write",
  "plans:commercial",
  "plans:progress",
  /** Prices, totals, payments and financing. Hygienists and assistants see the treatment, not the money. */
  "money:read",
  "payments:write",
  "agenda:read",
  "agenda:write",
  "tasks:read",
  "tasks:write",
  "recall:read",
  "recall:write",
  "notes:commercial:read",
  "notes:commercial:write",
  "notes:clinical:read",
  "notes:clinical:write",
  "catalogue:read",
  "catalogue:write",
  "kpis:read",
  "drafts:review",
  "audit:read",
  "users:manage",
  "settings:manage",
  "tokens:manage",
  "clinic:export",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const FRONT_OFFICE = [
  "leads:read",
  "leads:write",
  "patients:read",
  "patients:write",
  "consents:write",
  "plans:read",
  "plans:commercial",
  "money:read",
  "payments:write",
  "agenda:read",
  "agenda:write",
  "tasks:read",
  "tasks:write",
  "recall:read",
  "recall:write",
  "notes:commercial:read",
  "notes:commercial:write",
  "catalogue:read",
  "drafts:review",
] as const satisfies Permission[];

const MANAGEMENT = [
  ...FRONT_OFFICE,
  "patients:export",
  "catalogue:write",
  "kpis:read",
  "audit:read",
  "users:manage",
  "settings:manage",
  "tokens:manage",
] as const satisfies Permission[];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: [...MANAGEMENT, "clinic:export"],
  manager: MANAGEMENT,
  dentist: [
    "leads:read",
    "patients:read",
    "patients:write",
    "patients:export",
    "consents:write",
    "plans:read",
    "plans:write",
    "plans:commercial",
    "plans:progress",
    "money:read",
    "agenda:read",
    "agenda:write",
    "tasks:read",
    "tasks:write",
    "recall:read",
    "recall:write",
    "notes:commercial:read",
    "notes:commercial:write",
    "notes:clinical:read",
    "notes:clinical:write",
    "catalogue:read",
    "kpis:read",
  ],
  hygienist: [
    "patients:read",
    "plans:read",
    "plans:progress",
    "agenda:read",
    "agenda:write",
    "tasks:read",
    "tasks:write",
    "recall:read",
    "recall:write",
    "notes:clinical:read",
    "notes:clinical:write",
    "catalogue:read",
  ],
  assistant: [
    "patients:read",
    "plans:read",
    "agenda:read",
    "tasks:read",
    "tasks:write",
    "notes:clinical:read",
    "catalogue:read",
  ],
  receptionist: FRONT_OFFICE,
  coordinator: [...FRONT_OFFICE, "kpis:read"],
  external_dentist: [
    "patients:read",
    "plans:read",
    "plans:write",
    "plans:progress",
    "money:read",
    "agenda:read",
    "tasks:read",
    "tasks:write",
    "notes:clinical:read",
    "notes:clinical:write",
    "catalogue:read",
  ],
  dpo: ["audit:read"],
};

export function permissionsOf(roles: readonly Role[]): ReadonlySet<Permission> {
  return new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role]));
}

/** An external dentist sees only their own patients, unless another role gives them the whole clinic. */
export function seesOnlyOwnPatients(roles: readonly Role[]): boolean {
  return (
    roles.includes("external_dentist") &&
    !roles.some((role) => role !== "external_dentist" && ROLE_PERMISSIONS[role].includes("patients:read"))
  );
}

/** Spain: only a dentist may diagnose and own a treatment plan. */
export function canOwnPlans(roles: readonly Role[]): boolean {
  return roles.includes("dentist") || roles.includes("external_dentist");
}

export function canTreat(roles: readonly Role[]): boolean {
  return canOwnPlans(roles) || roles.includes("hygienist");
}

/** What each API scope needs from the person behind the token. A token never exceeds its owner. */
export const SCOPE_PERMISSION: Record<ApiScope, Permission> = {
  "leads:read": "leads:read",
  "leads:write": "leads:write",
  "patients:read-basic": "patients:read",
  "patients:read-contact": "patients:read",
  "plans:read": "plans:read",
  "appointments:read": "agenda:read",
  "tasks:read": "tasks:read",
  "tasks:write": "tasks:write",
  "notes:read-commercial": "notes:commercial:read",
  "kpis:read": "kpis:read",
  "drafts:write": "tasks:write",
};
