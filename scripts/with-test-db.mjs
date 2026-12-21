#!/usr/bin/env node
/**
 * Runs a command with TEST_DATABASE_URL pointing at a real, throwaway Postgres server.
 * It uses, in this order: TEST_DATABASE_URL if you set it, Docker, or a local Postgres installation.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error("Usage: with-test-db.mjs <command> [args]");

const IMAGE = "postgres:17-alpine";
const works = (bin, probe) => spawnSync(bin, probe, { stdio: "ignore", timeout: 10_000 }).status === 0;
const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function startDocker() {
  const port = await freePort();
  // Durability is off on purpose: the data lives for one test run.
  const id = execFileSync(
    "docker",
    [
      "run",
      "--rm",
      "-d",
      "-p",
      `127.0.0.1:${port}:5432`,
      "-e",
      "POSTGRES_USER=test",
      "-e",
      "POSTGRES_PASSWORD=test",
      "--tmpfs",
      "/var/lib/postgresql/data",
      IMAGE,
      "-c",
      "fsync=off",
      "-c",
      "full_page_writes=off",
      "-c",
      "synchronous_commit=off",
      "-c",
      "max_connections=200",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  ).trim();
  return {
    url: `postgres://test:test@127.0.0.1:${port}/postgres`,
    stop: () => spawnSync("docker", ["rm", "-f", id], { stdio: "ignore" }),
  };
}

async function startLocal() {
  const port = await freePort();
  const dir = mkdtempSync(path.join(tmpdir(), "dentalia-test-db-"));
  execFileSync("initdb", ["-D", dir, "-U", "test", "--auth=trust", "--encoding=UTF8", "--no-sync"], {
    stdio: "ignore",
  });
  execFileSync(
    "pg_ctl",
    [
      "-D",
      dir,
      "-w",
      "-l",
      path.join(dir, "log"),
      "-o",
      `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c fsync=off -c max_connections=200`,
      "start",
    ],
    { stdio: "ignore" },
  );
  return {
    url: `postgres://test@127.0.0.1:${port}/postgres`,
    stop: () => {
      spawnSync("pg_ctl", ["-D", dir, "-m", "immediate", "stop"], { stdio: "ignore" });
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function waitFor(url) {
  const { Client } = (await import("pg")).default;
  for (let attempt = 0; attempt < 100; attempt++) {
    const client = new Client({ connectionString: url });
    try {
      await client.connect();
      await client.end();
      return;
    } catch {
      await sleep(200);
    }
  }
  throw new Error("The test database did not start.");
}

let database;
if (process.env.TEST_DATABASE_URL) database = { url: process.env.TEST_DATABASE_URL, stop: () => {} };
else if (works("docker", ["info"])) database = await startDocker();
else if (works("initdb", ["--version"]) && works("pg_ctl", ["--version"])) database = await startLocal();
else {
  console.error(
    "Tests need Postgres. Start Docker, install Postgres 16+, or set TEST_DATABASE_URL to a server where a user may create databases.",
  );
  process.exit(1);
}

let code = 1;
try {
  await waitFor(database.url);
  code = await new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      env: { ...process.env, TEST_DATABASE_URL: database.url },
    });
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
    child.on("error", (error) => {
      console.error(error.message);
      resolve(1);
    });
    child.on("exit", (status) => resolve(status ?? 1));
  });
} finally {
  database.stop();
}
process.exit(code);
