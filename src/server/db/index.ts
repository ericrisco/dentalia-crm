import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/server/env";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Executor = Database | Transaction;

const globalForDb = globalThis as unknown as { dentaliaDb?: Database };

export function createDatabase(url: string, max = 10): Database & { $client: Pool } {
  return drizzle({ client: new Pool({ connectionString: url, max }), schema });
}

/** One pool per process. Reused across hot reloads in development. */
export function database(): Database {
  globalForDb.dentaliaDb ??= createDatabase(env().DATABASE_URL);
  return globalForDb.dentaliaDb;
}

export * as t from "./schema";
