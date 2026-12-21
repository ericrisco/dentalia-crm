/** Bundles the command-line scripts so that the Docker image needs neither tsx nor the development packages. */
import { build } from "esbuild";

await build({
  entryPoints: { migrate: "src/server/db/migrate.ts", seed: "src/server/db/seed/run.ts" },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  conditions: ["react-server"],
  // The standalone build already ships these.
  external: ["pg", "@node-rs/argon2", "nodemailer"],
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  logLevel: "warning",
});
