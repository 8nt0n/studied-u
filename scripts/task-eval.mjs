#!/usr/bin/env node
// One live call per session job (scripts/task-eval-entry.ts). Reads .env.local without printing keys.
// Usage: node scripts/task-eval.mjs [--live] [--deepseek-only]
//   default: replay recordings, call + record only what is missing; --deepseek-only: no fallback to Gemini.
import { build } from "esbuild";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = {};
try {
  for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {
  console.error("no .env.local");
}
const mode = process.argv.includes("--live") ? "record" : "auto";
console.log(`keys: deepseek ${env.DEEPSEEK_API_KEY ? "set" : "empty"}, gemini ${env.GEMINI_API_KEY ? "set" : "empty"}; mode ${mode}`);
const tmp = mkdtempSync(join(tmpdir(), "su-task-eval-"));
try {
  const file = join(tmp, "entry.mjs");
  await build({ entryPoints: [join(root, "scripts/task-eval-entry.ts")], bundle: true, platform: "node", format: "esm", outfile: file, logLevel: "error" });
  const { run } = await import(pathToFileURL(file).href);
  const res = await run({ geminiKey: process.argv.includes("--deepseek-only") ? "" : (env.GEMINI_API_KEY ?? ""), deepseekKey: env.DEEPSEEK_API_KEY ?? "", fixturesDir: join(root, "tests/fixtures/ai"), mode });
  console.log(JSON.stringify(res, null, 2));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
