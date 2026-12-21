import { describe, expect, it } from "vitest";
import { ROLES } from "@/lib/domain";
import { canOwnPlans, permissionsOf, ROLE_PERMISSIONS, seesOnlyOwnPatients } from "@/server/permissions";

const rolesWith = (permission: Parameters<ReturnType<typeof permissionsOf>["has"]>[0]) =>
  ROLES.filter((role) => ROLE_PERMISSIONS[role].includes(permission));

describe("role matrix", () => {
  it("lets only clinical roles read clinical notes", () =>
    expect(rolesWith("notes:clinical:read")).toEqual([
      "dentist",
      "hygienist",
      "assistant",
      "external_dentist",
    ]));
  it("keeps money away from hygienists and assistants", () => {
    expect(rolesWith("money:read")).not.toContain("hygienist");
    expect(rolesWith("money:read")).not.toContain("assistant");
  });
  it("limits staff, settings and tokens to management", () => {
    for (const permission of ["users:manage", "settings:manage", "tokens:manage"] as const)
      expect(rolesWith(permission)).toEqual(["owner", "manager"]);
  });
  it("lets only the owner export the whole clinic", () =>
    expect(rolesWith("clinic:export")).toEqual(["owner"]));
  it("gives the data protection officer the audit log and nothing else", () =>
    expect([...permissionsOf(["dpo"])]).toEqual(["audit:read"]));
  it("adds up the permissions of several roles", () =>
    expect(permissionsOf(["owner", "dentist"]).has("notes:clinical:read")).toBe(true));
});

it("only dentists own treatment plans", () => {
  expect(ROLES.filter((role) => canOwnPlans([role]))).toEqual(["dentist", "external_dentist"]);
});

it("scopes an external dentist unless another role opens the clinic", () => {
  expect(seesOnlyOwnPatients(["external_dentist"])).toBe(true);
  expect(seesOnlyOwnPatients(["external_dentist", "dpo"])).toBe(true);
  expect(seesOnlyOwnPatients(["external_dentist", "manager"])).toBe(false);
  expect(seesOnlyOwnPatients(["receptionist"])).toBe(false);
});
