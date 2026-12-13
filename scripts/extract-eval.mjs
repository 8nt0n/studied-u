#!/usr/bin/env node
// Prompt tuning for the extract_stats job: runs it on the notes in scripts/extract-eval-entry.ts (dev vault) through
// the real router and prints the stats. Reads .env.local without printing keys.
// Usage: node scripts/extract-eval.mjs [--dry] [--live] [--only N] [--out file.json] [--provider deepseek|gemini] [--thinking] [--raw] [--max-calls n]
//   --raw: without the consolidation pass.
//   --provider: use only that provider's key (a failure then stays visible instead of falling back).
//   default: replay recordings from tests/fixtures/ai (call + record only what is missing)
//   --dry: no calls, print sizes and the first prompt; --live: always call and re-record.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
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
const mode = process.argv.includes("--dry") ? "dry" : process.argv.includes("--live") ? "record" : "auto";
const provider = arg("--provider");
const only = arg("--only") !== undefined ? Number(arg("--only")) : undefined;
console.log(`keys: deepseek ${env.DEEPSEEK_API_KEY ? "set" : "empty"}, gemini ${env.GEMINI_API_KEY ? "set" : "empty"}; mode ${mode}`);

const tmp = mkdtempSync(join(tmpdir(), "su-extract-eval-"));
try {
  const file = join(tmp, "entry.mjs");
  await build({ entryPoints: [join(root, "scripts/extract-eval-entry.ts")], bundle: true, platform: "node", format: "esm", outfile: file, logLevel: "error" });
  const { run } = await import(pathToFileURL(file).href);
  const res = await run({
    geminiKey: provider === "deepseek" ? "" : (env.GEMINI_API_KEY ?? ""),
    deepseekKey: provider === "gemini" ? "" : (env.DEEPSEEK_API_KEY ?? ""),
    vault: join(homedir(), "dev", "studied-u-dev-vault"),
    fixturesDir: join(root, "tests/fixtures/ai"),
    mode,
    only,
    thinking: process.argv.includes("--thinking"),
    consolidate: !process.argv.includes("--raw"),
    maxCalls: arg("--max-calls") !== undefined ? Number(arg("--max-calls")) : undefined,
  });
  console.log(`real API calls: ${res.realCalls}`);
  const outFile = arg("--out");
  if (outFile) writeFileSync(outFile, JSON.stringify(res.out, null, 2));
  for (const n of res.out) {
    console.log(`\n=== ${n.note}`);
    if (n.prompt0 !== undefined) {
      console.log(`blocks ${n.blocks}, cards ${n.cards}, chunks ${n.chunks}, chars ${n.chars}`);
      if (process.argv.includes("--prompt")) console.log(n.prompt0);
      continue;
    }
    if (n.error) {
      console.log("ERROR", n.error, `${n.ms} ms`);
      continue;
    }
    const total = n.stats.reduce((s, b) => s + b.stats.length, 0);
    const core = n.stats.reduce((s, b) => s + b.stats.filter((x) => x.tier === "core").length, 0);
    console.log(`${n.blocks} blocks, ${n.chunks} chunk(s) → ${total} stats (${core} core) on ${n.stats.length} blocks, ${n.cardLinks.length} card links, ${n.ms} ms, $${n.costUsd?.toFixed(5)}`);
    console.log("usage:", JSON.stringify(n.usages), n.consolidation ? `+ ${JSON.stringify(n.consolidation)}` : "");
    if (n.warnings.length) console.log("warnings:", n.warnings);
    for (const b of n.stats) for (const s of b.stats) console.log(`  [${s.tier}/${s.kind}] ${s.text}   ⟵ ${b.block?.slice(0, 60)}`);
    for (const l of n.cardLinks) console.log(`  card "${l.q}" → ${[...l.existing, ...l.proposed].join(" | ")}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
