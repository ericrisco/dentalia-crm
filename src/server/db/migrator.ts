import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, escapeIdentifier, escapeLiteral } from "pg";
import { createDatabase } from "./index";

/** Tables the application may add to but never rewrite. */
const APPEND_ONLY = ["audit_log", "patient_consents", "plan_acceptances"];

export async function migrateDatabase(url: string, folder = path.resolve("drizzle")) {
  const db = createDatabase(url, 1);
  try {
    await migrate(db, { migrationsFolder: folder });
  } finally {
    await db.$client.end();
  }
}

/** Creates or updates the restricted role the application connects with. */
export async function grantAppRole(ownerUrl: string, appUrl: string) {
  const app = new URL(appUrl);
  const role = decodeURIComponent(app.username);
  const owner = decodeURIComponent(new URL(ownerUrl).username);
  if (!role || role === owner) {
    console.warn("The app uses the owner role. Use a separate role in production (see SECURITY.md).");
    return;
  }
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const name = escapeIdentifier(role);
    const password = escapeLiteral(decodeURIComponent(app.password));
    const { rowCount } = await client.query("select 1 from pg_roles where rolname = $1", [role]);
    await client.query(`${rowCount ? "alter" : "create"} role ${name} login password ${password}`);
    await client.query(`grant usage on schema public to ${name}`);
    await client.query(`grant select, insert, update, delete on all tables in schema public to ${name}`);
    await client.query(`grant usage, select on all sequences in schema public to ${name}`);
    for (const table of APPEND_ONLY)
      await client.query(`revoke update, delete, truncate on ${table} from ${name}`);
  } finally {
    await client.end();
  }
}
