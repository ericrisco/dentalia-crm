import { Client } from "pg";
import { loadEnvFile } from "./load-env";

/** Drops every table. Development only: it refuses to run against a remote database. */
loadEnvFile();
const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set.");
if (!["localhost", "127.0.0.1", "postgres"].includes(new URL(url).hostname)) {
  throw new Error("db:reset only runs against a local database.");
}
const client = new Client({ connectionString: url });
await client.connect();
await client.query("drop schema if exists drizzle cascade; drop schema public cascade; create schema public");
await client.end();
console.log("Database emptied.");
