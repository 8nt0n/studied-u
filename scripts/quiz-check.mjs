#!/usr/bin/env node
// Checks html quizzes in headless Chrome the way the plugin shows them (plan §15.7 step 4): kit + CSP + inlined
// images, SU.selfTest() must score 100 %, no script errors, no CSP violations, no network. Read-only.
// Usage: node scripts/quiz-check.mjs <quiz.html …> [--stats id,id] [--shots <dir>] [--size 896x616]
//   --shots   writes <n>-<name>-start/end/debug.png (debug = the kit's su-debug class, e.g. boxes see-through)
// pack-check.mjs runs the same check for every html task of a pack.
import path from "node:path";
import { ROOT, runEntry, takeOptions } from "./lib/run-entry.mjs";

const args = process.argv.slice(2);
const { stats, shots, size = "896x616" } = takeOptions(args, ["stats", "shots", "size"]);
if (!args.length) {
  console.error("usage: node scripts/quiz-check.mjs <quiz.html …> [--stats id,id] [--shots <dir>] [--size 896x616]");
  process.exit(2);
}
const m = /^(\d+)x(\d+)$/.exec(size);
if (!m) {
  console.error(`--size must look like 896x616, got "${size}"`);
  process.exit(2);
}
const statIds = stats ? stats.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
const res = await runEntry("scripts/quiz-check-entry.ts", {
  quizzes: args.map((f) => ({ file: path.resolve(f), statIds })),
  shots: shots ? path.resolve(shots) : undefined,
  width: Number(m[1]),
  height: Number(m[2]),
  root: ROOT,
});
console.log(res.text);
console.log(res.ok ? "\nOK" : "\nPROBLEMS");
process.exitCode = res.ok ? 0 : 1;
