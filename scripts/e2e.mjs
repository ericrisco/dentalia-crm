#!/usr/bin/env node
/**
 * Browser journeys against the production build and a freshly seeded demo clinic.
 * `npm run test:e2e` starts the Postgres server and calls this script. Arguments go to Playwright:
 *   npm run test:e2e -- quotes --headed
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "pg";

const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("TEST_DATABASE_URL is not set. Run `npm run test:e2e`.");
const DATABASE = "dentalia_e2e";

const run = (command, args, env) => {
  const { status } = spawnSync(command, args, { stdio: "inherit", env: { ...process.env, ...env } });
  if (status !== 0) process.exit(status ?? 1);
};
const sql = async (url, ...statements) => {
  const client = new Client({ connectionString: url });
  await client.connect();
  for (const statement of statements) await client.query(statement);
  await client.end();
};
const port = await new Promise((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const owner = new URL(base);
owner.pathname = `/${DATABASE}`;
const app = new URL(owner);
app.username = "dentalia_e2e";
app.password = "dentalia_e2e";
const env = {
  DATABASE_URL: app.toString(),
  MIGRATION_DATABASE_URL: owner.toString(),
  APP_URL: `http://127.0.0.1:${port}`,
  APP_SECRET: Buffer.alloc(32, "e2e").toString("base64"),
  SMTP_URL: "smtp://127.0.0.1:1",
};

await sql(base, `drop database if exists ${DATABASE} with (force)`, `create database ${DATABASE}`);
run("npm", ["run", "--silent", "db:migrate"], env);
run("npm", ["run", "--silent", "db:seed"], env);
// The journeys read in English. One of them switches to Spanish.
await sql(owner.toString(), "update users set locale = 'en'");

if (!(process.env.E2E_SKIP_BUILD && existsSync(".next/standalone/server.js")))
  run("npm", ["run", "--silent", "build"]);
rmSync(".next/standalone/.next/static", { recursive: true, force: true });
cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });

const server = spawn("node", [".next/standalone/server.js"], {
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, ...env, NODE_ENV: "production", PORT: String(port), HOSTNAME: "127.0.0.1" },
});
let status = 1;
try {
  for (let attempt = 0; ; attempt++) {
    const ready = await fetch(`${env.APP_URL}/api/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) break;
    if (attempt > 60) throw new Error("The app did not start.");
    await sleep(500);
  }
  const args = ["playwright", "test", ...process.argv.slice(2)];
  status = await new Promise((resolve) =>
    spawn("npx", args, { stdio: "inherit", env: { ...process.env, E2E_BASE_URL: env.APP_URL } }).on(
      "exit",
      resolve,
    ),
  );
} finally {
  server.kill();
}
process.exit(status ?? 1);
