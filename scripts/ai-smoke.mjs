#!/usr/bin/env node
// One small structured job through the real router (plan §9). Reads .env.local without printing keys.
// DeepSeek's key may be empty: then the router skips it (proves "skip provider without key").
// Usage: node scripts/ai-smoke.mjs [--live]   (default: replay a recording from tests/fixtures/ai/ if there is one,
// otherwise call the API once and record it; --live always calls and re-records; --deepseek-only leaves the Gemini key
// out, so a rejected request doesn't fall back and burn a second call).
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

const out = mkdtempSync(join(tmpdir(), "su-ai-smoke-"));
try {
  const file = join(out, "entry.mjs");
  await build({ entryPoints: [join(root, "scripts/ai-smoke-entry.ts")], bundle: true, platform: "node", format: "esm", outfile: file, logLevel: "error" });
  const { run } = await import(pathToFileURL(file).href);
  const { result, events, realCalls, ms } = await run({
    deepseekKey: env.DEEPSEEK_API_KEY ?? "",
    geminiKey: process.argv.includes("--deepseek-only") ? "" : (env.GEMINI_API_KEY ?? ""),
    fixturesDir: join(root, "tests/fixtures/ai"),
    mode,
  });
  console.log(`real API calls: ${realCalls}, ${ms} ms`);
  console.log("attempts:", JSON.stringify(result.attempts));
  if (result.ok) console.log("result:", JSON.stringify(result.value));
  else console.log("FAILED:", result.reason, result.detail);
  console.log("usage:", JSON.stringify(result.usages), `cost ≈ $${result.costUsd}`);
  console.log("log events:", JSON.stringify(events));
  process.exitCode = result.ok ? 0 : 1;
} finally {
  rmSync(out, { recursive: true, force: true });
}
