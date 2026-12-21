import { createDatabase, t } from "../index";
import { loadEnvFile } from "../load-env";
import { simulate } from "./simulate";

/** Fills an empty database with a fictional clinic. It never touches a database that already has one. */
loadEnvFile();
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set.");
if (process.env.APP_URL?.startsWith("https:"))
  throw new Error("The demo accounts have a published password. Set SEED_DEMO=false on a public address.");
const db = createDatabase(url, 4);
try {
  if ((await db.$count(t.clinics)) > 0)
    console.log("There is already a clinic in this database. Nothing was seeded.");
  else {
    const started = Date.now();
    const clinic = await simulate(db, new Date());
    console.log(`Seeded ${clinic.name} in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  }
} finally {
  await db.$client.end();
}
