import { existsSync } from "node:fs";

/** Command-line scripts read .env themselves; Next.js does it for the app. */
export function loadEnvFile() {
  if (existsSync(".env")) process.loadEnvFile(".env");
}
