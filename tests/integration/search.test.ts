import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { type Ctx } from "@/server/context";
import { type Database } from "@/server/db";
import { createLead, leadFilters, listLeads } from "@/server/modules/leads";
import { createPatient, listPatients, patientFilters, searchPatients } from "@/server/modules/patients";
import { makeAgent, makeTeam, testDatabase } from "../support/db";

let db: Database;
let team: Awaited<ReturnType<typeof makeTeam>>;

const names = (rows: { firstName: string; lastName: string }[]) =>
  rows.map((row) => `${row.firstName} ${row.lastName}`).sort();
const list = async (ctx: Ctx, q: string, status?: string) => {
  const { rows, total } = await listPatients(ctx, patientFilters.parse({ q, status }));
  return { names: names(rows), total };
};
const search = async (q: string) => names(await searchPatients(team.receptionist, q));
const leads = async (ctx: Ctx, q: string) =>
  (await listLeads(ctx, leadFilters.parse({ q }))).rows.map((row) => row.lead.name);

beforeAll(async () => {
  db = await testDatabase();
  team = await makeTeam(db);
  const other = await makeTeam(db);
  const patient = (
    ctx: Ctx,
    firstName: string,
    lastName: string,
    phone: string,
    email: string | null = null,
  ) => createPatient(ctx, { firstName, lastName, phone, email });
  await patient(team.receptionist, "Lucía", "Jiménez Núñez", "611 000 001", "lucia.jimenez@example.com");
  await patient(team.receptionist, "Pedro", "Jimenez", "611 000 002");
  await patient(team.receptionist, "Ana", "Muñoz Güell", "611 000 003");
  const archived = await patient(team.receptionist, "Tomás", "Jiménez Archivado", "611 000 004");
  await db.execute(sql`update patients set status = 'archived' where id = ${archived.id}`);
  await patient(other.receptionist, "Elena", "Jiménez", "611 000 005");
  await createLead(team.receptionist, {
    name: "Lucía Jiménez",
    phone: "622 987 654",
    email: "lucia.lead@example.com",
    source: "phone",
  });
  await createLead(other.receptionist, { name: "Elena Jiménez", phone: "622 000 111", source: "phone" });
});

describe("name search", () => {
  it("has the unaccent extension after the migrations", async () => {
    const { rows } = await db.execute(sql`select 1 from pg_extension where extname = 'unaccent'`);
    expect(rows).toHaveLength(1);
  });

  it("lists the same patients with or without accents, only from the clinic and not archived", async () => {
    const plain = await list(team.receptionist, "Jimenez");
    const accented = await list(team.receptionist, "Jiménez");
    expect(plain).toEqual({ names: ["Lucía Jiménez Núñez", "Pedro Jimenez"], total: 2 });
    expect(accented).toEqual(plain);
    expect((await list(team.receptionist, "Jimenez", "archived")).names).toEqual(["Tomás Jiménez Archivado"]);
  });

  it("finds a patient for the pickers ignoring accents and case", async () => {
    for (const q of ["jimenez", "JIMÉNEZ"]) {
      expect(await search(q)).toEqual(["Lucía Jiménez Núñez", "Pedro Jimenez"]);
    }
    expect(await search("lucia jimenez")).toEqual(["Lucía Jiménez Núñez"]);
    expect(await search("nunez")).toEqual(["Lucía Jiménez Núñez"]);
    expect(await search("Munoz")).toEqual(["Ana Muñoz Güell"]);
    expect(await search("guell")).toEqual(["Ana Muñoz Güell"]);
  });

  it("finds a lead ignoring accents and case, only from the clinic", async () => {
    for (const q of ["Jimenez", "Lucia", "LUCÍA JIMÉNEZ"]) {
      expect(await leads(team.receptionist, q)).toEqual(["Lucía Jiménez"]);
    }
  });

  it("still escapes LIKE wildcards", async () => {
    for (const q of ["%", "_"]) {
      expect((await list(team.receptionist, q)).total).toBe(0);
      expect(await search(`${q}${q}`)).toEqual([]);
      expect(await leads(team.receptionist, q)).toEqual([]);
    }
  });

  it("matches email and phone as before, and hides them from a blind agent", async () => {
    expect((await list(team.receptionist, "lucia.jimenez@")).names).toEqual(["Lucía Jiménez Núñez"]);
    expect(await search("611 000 002")).toEqual(["Pedro Jimenez"]);
    expect(await leads(team.receptionist, "lucia.lead@")).toEqual(["Lucía Jiménez"]);
    expect(await leads(team.receptionist, "987654")).toEqual(["Lucía Jiménez"]);
    const blind = await makeAgent(db, team.owner, ["leads:read"]);
    expect(await leads(blind, "Lucia")).toEqual(["Lucía Jiménez"]);
    expect(await leads(blind, "lucia.lead@")).toEqual([]);
    expect(await leads(blind, "987654")).toEqual([]);
  });
});
