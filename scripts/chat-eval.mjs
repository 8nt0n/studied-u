#!/usr/bin/env node
// Real calls for the chat agent on a fake host (scripts/chat-eval-entry.ts). Reads .env.local without printing keys.
// Usage: node scripts/chat-eval.mjs [--only name] [--max-calls n] [--live] [--replay]
//   default: replay tests/fixtures/ai/chat, call + record only what is missing. --max-calls is a hard cap (default 0 = no real calls).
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
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const mode = process.argv.includes("--replay") ? "replay" : process.argv.includes("--live") ? "record" : "auto";
const maxCalls = Number(arg("--max-calls") ?? 0);
const tmp = mkdtempSync(join(tmpdir(), "su-chat-eval-"));
try {
  const file = join(tmp, "entry.mjs");
  await build({ entryPoints: [join(root, "scripts/chat-eval-entry.ts")], bundle: true, platform: "node", format: "esm", outfile: file, logLevel: "error" });
  const { runChatEval } = await import(pathToFileURL(file).href);
  const res = await runChatEval({ deepseekKey: env.DEEPSEEK_API_KEY ?? "", geminiKey: env.GEMINI_API_KEY ?? "", fixturesDir: join(root, "tests/fixtures/ai"), mode, only: arg("--only"), maxCalls });
  console.log(`real API calls: ${res.realCalls}`);
  for (const r of res.out) {
    console.log(`\n=== ${r.scenario.name}: ${r.scenario.user}`);
    console.log(`provider ${r.turn.provider}, ${r.requests} requests, ${r.turn.rounds} tool rounds, triggered ${r.turn.triggered}, ${r.ms} ms, est. $${r.turn.costUsd}`);
    console.log("usage:", JSON.stringify(r.turn.usages));
    for (const c of r.turn.toolCalls) console.log(`  tool ${c.name} ${JSON.stringify(c.args)} -> ${JSON.stringify(c.result).slice(0, 220)}`);
    if (r.turn.cards.length) console.log("  cards:", JSON.stringify(r.turn.cards));
    if (r.turn.sources.length) console.log("  sources:", JSON.stringify(r.turn.sources));
    if (r.turn.error) console.log("  error:", JSON.stringify(r.turn.error));
    console.log(`  answer: ${r.turn.text}`);
    console.log(`  log: ${r.events.map((e) => (e.ev === "ai_fallback" ? `fallback:${e.reason}` : `${e.provider}`)).join(", ")}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
