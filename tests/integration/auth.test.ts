import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "@/server/auth/password";
import { acceptInvitation, login, logout, requestPasswordReset, resetPassword } from "@/server/auth/service";
import { ABSOLUTE_MS, IDLE_MS, readSession } from "@/server/auth/sessions";
import { noRequest } from "@/server/context";
import { type Database, t } from "@/server/db";
import { sendMail } from "@/server/mail";
import { inviteUser, setUserActive, setUserRoles } from "@/server/modules/users";
import { ctxFor, makeClinic, makeUser, NOW, type TestClinic, testDatabase } from "../support/db";
import { refuses } from "../support/expect";

vi.mock("@/server/mail", () => ({ sendMail: vi.fn() }));
const mail = vi.mocked(sendMail);

const PASSWORD = "correct horse battery";
const APP = "http://localhost:3000";
let db: Database;
let clinic: TestClinic;
let passwordHash: string;
const request = noRequest();
const later = (ms: number) => new Date(NOW.getTime() + ms);
const lastLinkToken = () => mail.mock.calls.at(-1)![0].params.url.split("/").at(-1)!;

beforeAll(async () => {
  db = await testDatabase();
  clinic = await makeClinic(db);
  passwordHash = await hashPassword(PASSWORD);
});
beforeEach(() => mail.mockClear());

describe("login", () => {
  it("opens a session and stores only the hash of its token", async () => {
    const user = await makeUser(db, clinic, ["receptionist"], { passwordHash });
    const { token } = await login(db, { email: user.email.toUpperCase(), password: PASSWORD }, request, NOW);
    const stored = await db.select().from(t.sessions).where(eq(t.sessions.userId, user.id));
    expect(stored).toHaveLength(1);
    expect(stored[0]!.tokenHash).not.toContain(token);
    expect((await readSession(db, token, NOW))?.user.id).toBe(user.id);
  });

  it("gives the same answer for a wrong password and an unknown address", async () => {
    const user = await makeUser(db, clinic, ["receptionist"], { passwordHash });
    await refuses(
      login(db, { email: user.email, password: "wrong password" }, request, NOW),
      "bad_credentials",
    );
    await refuses(
      login(db, { email: "nobody@clinic.example", password: PASSWORD }, request, NOW),
      "bad_credentials",
    );
  });

  it("slows down after five failures, even with the right password, and records it", async () => {
    const user = await makeUser(db, clinic, ["receptionist"], { passwordHash });
    for (let i = 0; i < 5; i++)
      await refuses(login(db, { email: user.email, password: "nope" }, request, NOW), "bad_credentials");
    await refuses(login(db, { email: user.email, password: PASSWORD }, request, NOW), "too_many_attempts");
    const actions = await db
      .select({ action: t.auditLog.action })
      .from(t.auditLog)
      .where(eq(t.auditLog.entityId, user.id));
    expect(actions.filter((a) => a.action === "login.failed")).toHaveLength(5);
    expect(actions.some((a) => a.action === "login.throttled")).toBe(true);
    await expect(
      login(db, { email: user.email, password: PASSWORD }, request, later(16 * 60_000)),
    ).resolves.toBeTruthy();
  });

  it("refuses a deactivated person", async () => {
    const user = await makeUser(db, clinic, ["receptionist"], { passwordHash, isActive: false });
    await refuses(login(db, { email: user.email, password: PASSWORD }, request, NOW), "bad_credentials");
  });
});

describe("sessions", () => {
  it("end after an hour idle, after twelve hours, and on logout", async () => {
    const user = await makeUser(db, clinic, ["receptionist"], { passwordHash });
    const signIn = () => login(db, { email: user.email, password: PASSWORD }, request, NOW);
    const idle = await signIn();
    expect(await readSession(db, idle.token, later(IDLE_MS + 1))).toBeNull();
    const active = await signIn();
    for (let ms = IDLE_MS / 2; ms < ABSOLUTE_MS; ms += IDLE_MS / 2)
      expect(await readSession(db, active.token, later(ms))).not.toBeNull();
    expect(await readSession(db, active.token, later(ABSOLUTE_MS + 1))).toBeNull();
    const closed = await signIn();
    await logout(db, closed.token, request, NOW);
    expect(await readSession(db, closed.token, NOW)).toBeNull();
  });
});

describe("password reset", () => {
  it("works once, within the hour, and closes every session", async () => {
    const user = await makeUser(db, clinic, ["receptionist"], { passwordHash });
    const { token } = await login(db, { email: user.email, password: PASSWORD }, request, NOW);
    await (
      await requestPasswordReset(db, { email: user.email }, request, APP, NOW)
    )?.();
    const link = lastLinkToken();
    await refuses(
      resetPassword(db, { token: link, password: "a brand new secret" }, request, later(61 * 60_000)),
      "link_expired",
    );
    await resetPassword(db, { token: link, password: "a brand new secret" }, request, NOW);
    expect(await readSession(db, token, NOW)).toBeNull();
    await refuses(
      resetPassword(db, { token: link, password: "another new secret" }, request, NOW),
      "link_expired",
    );
    await expect(
      login(db, { email: user.email, password: "a brand new secret" }, request, NOW),
    ).resolves.toBeTruthy();
  });

  it("says nothing about unknown addresses", async () => {
    await expect(
      requestPasswordReset(db, { email: "ghost@clinic.example" }, request, APP, NOW),
    ).resolves.toBeNull();
    expect(mail).not.toHaveBeenCalled();
  });
});

describe("invitations and roles", () => {
  it("lets a manager invite staff but not an owner", async () => {
    const manager = ctxFor(db, clinic, await makeUser(db, clinic, ["manager"]));
    await refuses(
      inviteUser(manager, { email: "boss@clinic.example", name: "Boss", roles: ["owner"] }, APP),
      "forbidden",
    );
    await inviteUser(manager, { email: "new@clinic.example", name: "New", roles: ["receptionist"] }, APP);
    const link = lastLinkToken();
    const accept = () =>
      acceptInvitation(db, { token: link, name: "New Person", password: "a long enough one" }, request, NOW);
    const { token } = await accept();
    expect((await readSession(db, token, NOW))?.roles).toEqual(["receptionist"]);
    await refuses(accept(), "link_expired");
  });

  it("refuses invitations from people without the permission", async () => {
    const receptionist = ctxFor(db, clinic, await makeUser(db, clinic, ["receptionist"]));
    await refuses(
      inviteUser(receptionist, { email: "x@clinic.example", name: "X", roles: ["receptionist"] }, APP),
      "forbidden",
    );
  });

  it("protects ownership and one's own access", async () => {
    const own = await makeClinic(db);
    const ownerUser = await makeUser(db, own, ["owner"]);
    const managerUser = await makeUser(db, own, ["manager"]);
    const owner = ctxFor(db, own, ownerUser);
    const manager = ctxFor(db, own, managerUser);
    await refuses(setUserRoles(manager, ownerUser.id, ["receptionist"]), "forbidden");
    await refuses(setUserRoles(manager, managerUser.id, ["manager", "dentist"]), "cannot_change_self");
    await refuses(setUserActive(manager, ownerUser.id, false), "forbidden");
    await refuses(setUserActive(owner, ownerUser.id, false), "cannot_change_self");
    const second = await makeUser(db, own, ["owner"]);
    await setUserRoles(ctxFor(db, own, second), ownerUser.id, ["receptionist"]);
    expect(await db.select().from(t.userRoles).where(eq(t.userRoles.userId, ownerUser.id))).toMatchObject([
      { role: "receptionist" },
    ]);
  });

  it("ends sessions and agent tokens when someone is deactivated", async () => {
    const owner = ctxFor(db, clinic, await makeUser(db, clinic, ["owner"]));
    const leaver = await makeUser(db, clinic, ["manager"], { passwordHash });
    const { token } = await login(db, { email: leaver.email, password: PASSWORD }, request, NOW);
    await db.insert(t.apiTokens).values({
      clinicId: clinic.id,
      userId: leaver.id,
      name: "x",
      prefix: "x",
      tokenHash: "leaver",
      scopes: ["kpis:read"],
      expiresAt: later(1e9),
    });
    await setUserActive(owner, leaver.id, false);
    expect(await readSession(db, token, NOW)).toBeNull();
    const [row] = await db.select().from(t.apiTokens).where(eq(t.apiTokens.tokenHash, "leaver"));
    expect(row!.revokedAt).not.toBeNull();
  });
});
