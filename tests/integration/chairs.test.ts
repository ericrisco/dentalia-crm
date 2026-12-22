import { and, asc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { type Database, t } from "@/server/db";
import { listChairs } from "@/server/modules/agenda";
import { moveChair, saveChair } from "@/server/modules/clinic";
import { makeClinic, makeTeam, makeUser, ctxFor, testDatabase } from "../support/db";
import { refuses } from "../support/expect";

let db: Database;
beforeAll(async () => {
  db = await testDatabase();
});

/** A clinic with no chairs yet, and its manager. */
async function emptyClinic() {
  const clinic = await makeClinic(db);
  return ctxFor(db, clinic, await makeUser(db, clinic, ["manager"]));
}

const names = (chairs: { name: string }[]) => chairs.map((chair) => chair.name);

describe("chair order", () => {
  it("lists numbered chairs in natural order, not as text", async () => {
    const manager = await emptyClinic();
    for (const name of ["Room 1", "Room 2", "Room 10"]) await saveChair(manager, null, { name });
    expect(names(await listChairs(manager))).toEqual(["Room 1", "Room 2", "Room 10"]);
  });

  it("puts a new chair last and keeps its place when it is renamed or switched off", async () => {
    const manager = await emptyClinic();
    const first = await saveChair(manager, null, { name: "Zeta" });
    expect(first.position).toBe(1);
    await saveChair(manager, null, { name: "Beta" });
    const alpha = await saveChair(manager, null, { name: "Alpha" });
    expect(alpha.position).toBe(3);
    expect(names(await listChairs(manager))).toEqual(["Zeta", "Beta", "Alpha"]);

    await saveChair(manager, first.id, { name: "Aaa", isActive: false });
    expect(names(await listChairs(manager, false))).toEqual(["Aaa", "Beta", "Alpha"]);
    expect(names(await listChairs(manager))).toEqual(["Beta", "Alpha"]);
  });
});

describe("moving a chair", () => {
  async function threeChairs() {
    const manager = await emptyClinic();
    const [a, b, c] = [
      await saveChair(manager, null, { name: "Room 1" }),
      await saveChair(manager, null, { name: "Room 2" }),
      await saveChair(manager, null, { name: "Room 3", isActive: false }),
    ];
    return { manager, a: a!, b: b!, c: c! };
  }

  it("swaps a chair with the one above or below it, inactive ones included", async () => {
    const { manager, a, c } = await threeChairs();
    await moveChair(manager, c.id, "up");
    expect(names(await listChairs(manager, false))).toEqual(["Room 1", "Room 3", "Room 2"]);
    expect(names(await listChairs(manager))).toEqual(["Room 1", "Room 2"]);
    await moveChair(manager, a.id, "down");
    expect(names(await listChairs(manager, false))).toEqual(["Room 3", "Room 1", "Room 2"]);
  });

  it("does nothing at the edges", async () => {
    const { manager, a, c } = await threeChairs();
    await moveChair(manager, a.id, "up");
    await moveChair(manager, c.id, "down");
    expect(names(await listChairs(manager, false))).toEqual(["Room 1", "Room 2", "Room 3"]);
  });

  it("writes who moved it and from where to where", async () => {
    const { manager, b } = await threeChairs();
    await moveChair(manager, b.id, "up");
    const rows = await db
      .select()
      .from(t.auditLog)
      .where(and(eq(t.auditLog.entityId, b.id), eq(t.auditLog.action, "chair.moved")))
      .orderBy(asc(t.auditLog.seq));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity: "chair", changes: { position: { from: 2, to: 1 } } });
  });

  it("refuses people who may not change the settings", async () => {
    const team = await makeTeam(db);
    for (const who of [team.receptionist, team.dentist]) {
      await refuses(moveChair(who, team.chair2.id, "up"), "forbidden");
    }
    expect(names(await listChairs(team.manager))).toEqual(["Room 1", "Room 2"]);
  });

  it("refuses a chair of another clinic and leaves it alone", async () => {
    const [ours, theirs] = await Promise.all([makeTeam(db), makeTeam(db)]);
    await refuses(moveChair(ours.manager, theirs.chair2.id, "up"), "not_found");
    await refuses(moveChair(ours.manager, "not-a-uuid", "up"), "not_found");
    expect(names(await listChairs(theirs.manager))).toEqual(["Room 1", "Room 2"]);
  });

  it("refuses a direction that is not up or down", async () => {
    const team = await makeTeam(db);
    await expect(moveChair(team.manager, team.chair.id, "sideways" as never)).rejects.toThrow();
  });
});
