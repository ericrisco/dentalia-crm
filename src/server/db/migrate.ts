import { grantAppRole, migrateDatabase } from "./migrator";
import { loadEnvFile } from "./load-env";

loadEnvFile();
const appUrl = process.env.DATABASE_URL;
if (!appUrl) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
const ownerUrl = process.env.MIGRATION_DATABASE_URL ?? appUrl;

await migrateDatabase(ownerUrl);
await grantAppRole(ownerUrl, appUrl);
console.log("Database is up to date.");
