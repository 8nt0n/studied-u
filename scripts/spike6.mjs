#!/usr/bin/env node
// Spike 6, see scripts/spike6-entry.ts. Default: replay tests/fixtures/ai/spike6, call + record only what is missing.
// Reads .env.local without printing keys. Usage: node scripts/spike6.mjs [--out file.json]
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const tmp = mkdtempSync(join(tmpdir(), "su-spike6-"));
try {
  const file = join(tmp, "entry.mjs");
  await build({ entryPoints: [join(root, "scripts/spike6-entry.ts")], bundle: true, platform: "node", format: "esm", outfile: file, logLevel: "error" });
  const { run } = await import(pathToFileURL(file).href);
  const res = await run({ deepseekKey: env.DEEPSEEK_API_KEY ?? "", geminiKey: env.GEMINI_API_KEY ?? "", fixturesDir: join(root, "tests/fixtures/ai/spike6"), mode: "auto" });
  const i = process.argv.indexOf("--out");
  if (i >= 0) writeFileSync(process.argv[i + 1], JSON.stringify(res, null, 2));
  console.log(JSON.stringify(res, null, 1));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
