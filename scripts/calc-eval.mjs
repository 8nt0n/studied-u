#!/usr/bin/env node
// P4 eval of generate_calc (scripts/calc-eval-entry.ts) on a vault's real stats. Reads .env.local without printing
// keys; DeepSeek only, no Gemini fallback.
// Usage: node scripts/calc-eval.mjs <vault> [--data Studied.u] [--subject mathe-lk] [--name "Mathe LK"] [--count 15]
//        [--out <dir>] [--live] [--dry]
//   default: replay recorded responses and call only for what is missing; --live records every call anew; --dry only
//   lists the chosen stats.
// Then: python3 scripts/calc-check.py <out>/pack.json  (sympy re-check of every task that passed).
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, runEntry, takeOptions } from "./lib/run-entry.mjs";

const args = process.argv.slice(2);
const opt = takeOptions(args, ["data", "subject", "name", "count", "out"], ["live", "dry"]);
if (args.length !== 1) {
  console.error('usage: node scripts/calc-eval.mjs <vault> [--data Studied.u] [--subject mathe-lk] [--name "Mathe LK"] [--count 15] [--out <dir>] [--live]');
  process.exit(2);
}
const env = {};
try {
  for (const line of readFileSync(join(ROOT, ".env.local"), "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {
  console.error("no .env.local: only recorded responses can be replayed");
}
const out = opt.out ?? join(tmpdir(), "su-calc-eval");
console.log(`deepseek key ${env.DEEPSEEK_API_KEY ? "set" : "empty"}; mode ${opt.live ? "record" : "auto"}; out ${out}`);
const res = await runEntry("scripts/calc-eval-entry.ts", {
  vault: args[0],
  dataFolder: opt.data ?? "Studied.u",
  subject: opt.subject ?? "mathe-lk",
  subjectName: opt.name ?? "Mathe LK",
  count: Number(opt.count ?? 15),
  deepseekKey: env.DEEPSEEK_API_KEY ?? "",
  fixturesDir: join(ROOT, "tests/fixtures/ai"),
  mode: opt.live ? "record" : "auto",
  out,
  dry: !!opt.dry,
});
console.log(res.text);
process.exit(res.ok ? 0 : 1);
