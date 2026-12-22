import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { afterAll } from "vitest";
import { type ApiScope, type Role } from "@/lib/domain";
import { type Actor, type Ctx, noRequest, userActor } from "@/server/context";
import { createDatabase, type Database, t } from "@/server/db";
import { agentPermissions } from "@/server/modules/tokens";
import { permissionsOf } from "@/server/permissions";
import { TEMPLATE } from "./global-setup";

/** A private copy of the migrated database for one test file. */
export async function testDatabase(): Promise<Database> {
  const base = process.env.TEST_DATABASE_URL!;
  const name = `t_${randomBytes(6).toString("hex")}`;
  const admin = new Client({ connectionString: base });
  await admin.connect();
  // Cloning needs the template idle; parallel files may collide for a moment.
  for (let attempt = 0; ; attempt++) {
    try {
      await admin.query(`create database ${name} template ${TEMPLATE}`);
      break;
    } catch (error) {
      if (attempt > 50) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const url = new URL(base);
  url.pathname = `/${name}`;
  const db = createDatabase(url.toString(), 5);
  afterAll(async () => {
    await db.$client.end();
    await admin.query(`drop database if exists ${name} with (force)`);
    await admin.end();
  });
  return db;
}

let counter = 0;
const unique = () => `${++counter}-${randomBytes(3).toString("hex")}`;

/** Wednesday 14 January 2026, 10:00 in Madrid. A fixed clock keeps date rules testable. */
export const NOW = new Date("2026-01-14T09:00:00Z");

export async function makeClinic(db: Database, overrides: Partial<typeof t.clinics.$inferInsert> = {}) {
  const [clinic] = await db
    .insert(t.clinics)
    .values({
      name: `Clinic ${unique()}`,
      legalName: "Test SLP",
      taxId: "B00000000",
      address: "Calle Falsa 1",
      city: "Madrid",
      phone: "910000000",
      email: "hello@clinic.example",
      ...overrides,
    })
    .returning();
  return clinic!;
}
export type TestClinic = Awaited<ReturnType<typeof makeClinic>>;

export async function makeUser(
  db: Database,
  clinic: TestClinic,
  roles: Role[],
  overrides: Partial<typeof t.users.$inferInsert> = {},
) {
  const [user] = await db
    .insert(t.users)
    .values({
      clinicId: clinic.id,
      email: `user-${unique()}@clinic.example`,
      name: `User ${unique()}`,
      ...overrides,
    })
    .returning();
  await db.insert(t.userRoles).values(roles.map((role) => ({ clinicId: clinic.id, userId: user!.id, role })));
  return { ...user!, roles };
}
export type TestUser = Awaited<ReturnType<typeof makeUser>>;

export function ctxFor(db: Database, clinic: TestClinic, user: TestUser, now = NOW): Ctx {
  return { db, clinic, actor: userActor(user), request: noRequest(), now: () => now };
}

/** Same person and database at another moment. */
export const at = (ctx: Ctx, iso: string): Ctx => ({ ...ctx, now: () => new Date(iso) });

/** A clinic with one person per role that matters in most tests. */
export async function makeTeam(db: Database, overrides: Partial<typeof t.clinics.$inferInsert> = {}) {
  const clinic = await makeClinic(db, overrides);
  const as = async (roles: Role[]) => ctxFor(db, clinic, await makeUser(db, clinic, roles));
  const [owner, manager, dentist, hygienist, receptionist, coordinator, external, dpo] = await Promise.all([
    as(["owner"]),
    as(["manager"]),
    as(["dentist"]),
    as(["hygienist"]),
    as(["receptionist"]),
    as(["coordinator"]),
    as(["external_dentist"]),
    as(["dpo"]),
  ]);
  const [chair] = await db
    .insert(t.chairs)
    .values({ clinicId: clinic.id, name: "Room 1", position: 1 })
    .returning();
  const [chair2] = await db
    .insert(t.chairs)
    .values({ clinicId: clinic.id, name: "Room 2", position: 2 })
    .returning();
  return {
    clinic,
    owner,
    manager,
    dentist,
    hygienist,
    receptionist,
    coordinator,
    external,
    dpo,
    chair: chair!,
    chair2: chair2!,
  };
}

export async function makeCatalogue(db: Database, clinic: TestClinic) {
  const base = { clinicId: clinic.id, sessions: 1 };
  const [filling, cleaning, whitening, implant] = await db
    .insert(t.procedures)
    .values([
      {
        ...base,
        code: "REST-01",
        nameEn: "Composite filling",
        nameEs: "Obturación de composite",
        specialty: "restorative",
        unit: "surface",
        durationMinutes: 45,
      },
      {
        ...base,
        code: "PREV-01",
        nameEn: "Cleaning",
        nameEs: "Tartrectomía",
        specialty: "prevention",
        unit: "mouth",
        durationMinutes: 40,
        hygienistAllowed: true,
        recallType: "hygiene",
        recallMonths: 6,
      },
      {
        ...base,
        code: "EST-01",
        nameEn: "In-office whitening",
        nameEs: "Blanqueamiento en clínica",
        specialty: "aesthetics",
        unit: "mouth",
        durationMinutes: 75,
        vatRegime: "standard_21",
      },
      {
        ...base,
        code: "IMP-01",
        nameEn: "Implant",
        nameEs: "Implante",
        specialty: "implants",
        unit: "tooth",
        durationMinutes: 90,
      },
    ])
    .returning();
  const [list] = await db
    .insert(t.priceLists)
    .values({ clinicId: clinic.id, name: "Private", validFrom: "2025-01-01" })
    .returning();
  await db.insert(t.priceListItems).values([
    { clinicId: clinic.id, priceListId: list!.id, procedureId: filling!.id, priceCents: 8000 },
    { clinicId: clinic.id, priceListId: list!.id, procedureId: cleaning!.id, priceCents: 6000 },
    { clinicId: clinic.id, priceListId: list!.id, procedureId: whitening!.id, priceCents: 30000 },
    { clinicId: clinic.id, priceListId: list!.id, procedureId: implant!.id, priceCents: 120000 },
  ]);
  return { filling: filling!, cleaning: cleaning!, whitening: whitening!, implant: implant!, list: list! };
}

export async function makeCadence(
  db: Database,
  clinic: TestClinic,
  trigger: "quote_presented" | "lead_created" | "no_show",
  offsets: number[],
  skipWeekends = false,
) {
  const [template] = await db
    .insert(t.cadenceTemplates)
    .values({ clinicId: clinic.id, trigger, skipWeekends })
    .returning();
  await db.insert(t.cadenceSteps).values(
    offsets.map((offsetDays) => ({
      clinicId: clinic.id,
      templateId: template!.id,
      offsetDays,
      channel: "phone" as const,
      title: `Follow up D${offsetDays}`,
      assigneeRole: "coordinator" as const,
    })),
  );
}

export async function makeAgent(db: Database, owner: Ctx, scopes: ApiScope[]): Promise<Ctx> {
  const [token] = await db
    .insert(t.apiTokens)
    .values({
      clinicId: owner.clinic.id,
      userId: owner.actor.userId!,
      name: "Test agent",
      prefix: "dcrm_test",
      tokenHash: unique(),
      scopes,
      expiresAt: new Date("2030-01-01"),
    })
    .returning();
  const actor: Actor = {
    ...owner.actor,
    type: "agent",
    permissions: agentPermissions(scopes, permissionsOf(owner.actor.roles)),
    token: { id: token!.id, name: token!.name, scopes },
  };
  return { ...owner, actor };
}
