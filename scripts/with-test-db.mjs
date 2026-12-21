#!/usr/bin/env node
/**
 * Runs a command with TEST_DATABASE_URL pointing at a real, throwaway PostgreSQL server.
 * The server comes from npm (`embedded-postgres`), so it needs no Docker, no installation and no network.
 * Set TEST_DATABASE_URL yourself to use another server; its user must be able to create databases.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error("Usage: with-test-db.mjs <command> [args]");

const stopWith = (message) => {
  console.error(message);
  process.exit(1);
};
const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/** Folder with the PostgreSQL programs for this computer. */
async function binaries() {
  const name = `@embedded-postgres/${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
  let entry;
  try {
    // Resolved from the parent package, which is the one that depends on it.
    entry = createRequire(createRequire(import.meta.url).resolve("embedded-postgres")).resolve(name);
  } catch {
    stopWith(`No PostgreSQL for this computer (${name}). Run \`npm ci\`, or set TEST_DATABASE_URL.`);
  }
  let root = path.dirname(entry);
  while (!existsSync(path.join(root, "package.json"))) root = path.dirname(root);
  // npm cannot store symbolic links. The package restores them when it is installed, unless scripts are off.
  const { hydrateSymlinks } = await import(path.join(root, "scripts/hydrate-symlinks.js"));
  await hydrateSymlinks();
  return path.join(root, "native/bin");
}

async function start() {
  if (process.getuid?.() === 0)
    stopWith("PostgreSQL does not run as root. Use another user, or set TEST_DATABASE_URL.");
  const bin = await binaries();
  const port = await freePort();
  const dir = mkdtempSync(path.join(tmpdir(), "dentalia-test-db-"));
  const log = path.join(dir, "log");
  // Durability is off on purpose: the data lives for one test run.
  const settings = {
    port,
    listen_addresses: "127.0.0.1",
    unix_socket_directories: "",
    fsync: "off",
    synchronous_commit: "off",
    full_page_writes: "off",
    max_connections: 100,
    shared_buffers: "64MB",
  };
  const options = Object.entries(settings).map(([key, value]) => `-c ${key}='${value}'`);
  try {
    execFileSync(
      path.join(bin, "initdb"),
      [
        ...["-D", dir, "-U", "test", "--auth=trust", "--encoding=UTF8", "--no-sync"],
        ...["--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8"],
      ],
      { stdio: "pipe" },
    );
    execFileSync(path.join(bin, "pg_ctl"), ["-D", dir, "-w", "-l", log, "-o", options.join(" "), "start"], {
      stdio: "ignore",
    });
  } catch (error) {
    const detail = existsSync(log) ? readFileSync(log, "utf8") : String(error.stderr ?? error.message);
    rmSync(dir, { recursive: true, force: true });
    stopWith(`The test database did not start.\n${detail.trim().split("\n").slice(-10).join("\n")}`);
  }
  return {
    url: `postgres://test@127.0.0.1:${port}/postgres`,
    stop: () => {
      spawnSync(path.join(bin, "pg_ctl"), ["-D", dir, "-m", "immediate", "stop"], { stdio: "ignore" });
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const { url, stop } = process.env.TEST_DATABASE_URL
  ? { url: process.env.TEST_DATABASE_URL, stop: () => {} }
  : await start();
const child = spawn(command, args, { stdio: "inherit", env: { ...process.env, TEST_DATABASE_URL: url } });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
const status = await new Promise((resolve) => {
  child.on("error", (error) => {
    console.error(error.message);
    resolve(1);
  });
  child.on("exit", (code) => resolve(code ?? 1));
});
stop();
process.exit(status);
