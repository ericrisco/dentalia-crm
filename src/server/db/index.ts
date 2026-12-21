import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import { env } from "@/server/env";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Executor = Database | Transaction;

/**
 * A failed query must not carry patient data into a log. Drizzle writes the values of the query into the error
 * message, and PostgreSQL repeats some in `detail`, so both are wiped before anyone can print them.
 */
class DiscreetClient extends Client {
  // The signature of `pg` has many overloads. This one covers how the pool and Drizzle call it.
  override query(...args: unknown[]): never {
    const wipe = (error: unknown) => {
      for (const arg of args) if (Array.isArray(arg)) arg.fill("[hidden]");
      if (error instanceof Error) for (const key of ["detail", "where", "hint"]) delete error[key as never];
    };
    const callback = args.at(-1);
    if (typeof callback === "function")
      args[args.length - 1] = (error: unknown, result: unknown) => {
        if (error) wipe(error);
        callback(error, result);
      };
    const running: unknown = (super.query as (...all: unknown[]) => unknown).apply(this, args);
    if (!(running instanceof Promise)) return running as never;
    return running.catch((error: unknown) => {
      wipe(error);
      throw error;
    }) as never;
  }
}

const globalForDb = globalThis as unknown as { dentaliaDb?: Database };

export function createDatabase(url: string, max = 10): Database & { $client: Pool } {
  return drizzle({ client: new Pool({ connectionString: url, max, Client: DiscreetClient }), schema });
}

/** One pool per process. Reused across hot reloads in development. */
export function database(): Database {
  globalForDb.dentaliaDb ??= createDatabase(env().DATABASE_URL);
  return globalForDb.dentaliaDb;
}

export * as t from "./schema";
