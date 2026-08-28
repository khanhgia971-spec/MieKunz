#!/usr/bin/env node
/**
 * Prepare dist/ for Wrangler.
 *
 * Do NOT ship TanStack Start's empty #root + SSR client — that paints a
 * black page on Cloudflare because the React tree never hydrates.
 * Copy the visible MieKunz shell instead.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = join(ROOT, "dist");
const SHELL = join(ROOT, "scripts/cf-shell.html");
const PUBLIC = join(ROOT, "public");

if (process.env.MIEKUNZ_CF_BUILD === "1") {
  console.log("[cf-build] already ran — skipping nested invoke");
  process.exit(0);
}
process.env.MIEKUNZ_CF_BUILD = "1";

mkdirSync(DIST, { recursive: true });

if (existsSync(PUBLIC)) {
  cpSync(PUBLIC, DIST, { recursive: true });
}

if (!existsSync(SHELL)) {
  console.error("[cf-build] missing scripts/cf-shell.html");
  process.exit(1);
}
copyFileSync(SHELL, join(DIST, "index.html"));
copyFileSync(SHELL, join(DIST, "404.html"));

if (!existsSync(join(DIST, "favicon.svg"))) {
  writeFileSync(
    join(DIST, "favicon.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><ellipse cx="32" cy="38" rx="18" ry="16" fill="#ffb3cc"/></svg>\n`,
  );
}

console.log("[cf-build] wrote visible MieKunz shell to dist/index.html");

const prepare = spawnSync(process.execPath, [join(ROOT, "scripts/cf-prepare.mjs")], {
  cwd: ROOT,
  stdio: "inherit",
  env: process.env,
});
if (prepare.status !== 0) {
  console.warn("[cf-build] D1 prepare skipped — assets deploy will continue");
}

console.log("[cf-build] dist/ ready", readFileSync(join(DIST, "index.html"), "utf8").includes("Store.") ? "(landing visible)" : "(check shell)");
