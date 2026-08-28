#!/usr/bin/env node
/**
 * Cloudflare deploy entrypoint.
 *
 * 1. Provision / locate D1 `mie-kunz-db` and write the real database_id
 * 2. Apply D1 migrations
 * 3. wrangler deploy
 *
 * Set the Workers Builds "Deploy command" to:
 *   npm run cf:deploy
 *
 * If the dashboard still runs `npx wrangler deploy`, `npm run build` already
 * calls cf-prepare so the placeholder UUID is gone before deploy.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: "inherit",
    env: process.env,
    shell: false,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run(process.execPath, [join(ROOT, "scripts/cf-build.mjs")]);
run(process.execPath, [join(ROOT, "scripts/cf-prepare.mjs"), "--force"]);
run("npx", ["--yes", "wrangler@4", "deploy"]);
