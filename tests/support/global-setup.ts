import { Client } from "pg";
import { migrateDatabase } from "@/server/db/migrator";

export const TEMPLATE = "dentalia_test_template";

/** Migrates one template database. Each test file then clones it, which takes milliseconds. */
export default async function setup() {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error("TEST_DATABASE_URL is not set. Run the tests with `npm test`.");
  const client = new Client({ connectionString: base });
  await client.connect();
  await client.query(`drop database if exists ${TEMPLATE} with (force)`);
  await client.query(`create database ${TEMPLATE}`);
  await client.end();
  const url = new URL(base);
  url.pathname = `/${TEMPLATE}`;
  await migrateDatabase(url.toString());
}
