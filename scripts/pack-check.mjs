#!/usr/bin/env node
// Checks quiz packs (plan §15.7) with the plugin's own validators before they go to the tablet, the calc tasks
// with sympy (scripts/calc-check.py) and every html quiz in headless Chrome (scripts/quiz-check-entry.ts). Read-only.
// Usage: node scripts/pack-check.mjs <vault> [pack folder name …] [--data Studied.u] [--shots <dir>]
//   --shots  screenshots of every quiz (start, end, debug) to look at before syncing
//   Exit code 1 if a pack has a problem (a skipped task, or the whole pack).
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, runEntry, takeOptions } from "./lib/run-entry.mjs";

const args = process.argv.slice(2);
const { data = "Studied.u", shots } = takeOptions(args, ["data", "shots"]);
const [vault, ...only] = args;
if (!vault) {
  console.error("usage: node scripts/pack-check.mjs <vault> [pack folder name …] [--data Studied.u]");
  process.exit(2);
}
const res = await runEntry("scripts/pack-check-entry.ts", { vault, dataFolder: data, only });
console.log(res.text);
const sympyOk = await sympyCheck();
const quizOk = await quizCheck();
const ok = res.ok && sympyOk && quizOk;
console.log(ok ? "\nOK" : "\nPROBLEMS: fix them before syncing");
process.exitCode = ok ? 0 : 1;

/** The packs to look at: [{dir, file, pack}] (unreadable ones are reported by the main check). */
async function packs() {
  const root = path.join(vault, data, "packs");
  let dirs = [];
  try {
    dirs = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
  if (only.length) dirs = dirs.filter((d) => only.includes(d) || only.includes(`packs/${d}`));
  const out = [];
  for (const d of dirs) {
    const file = path.join(root, d, "pack.json");
    try {
      const pack = JSON.parse(await readFile(file, "utf8"));
      if (Array.isArray(pack.tasks)) out.push({ dir: path.join(root, d), name: d, file, pack });
    } catch {
      // reported above
    }
  }
  return out;
}

/** Every html task: played in headless Chrome with kit + CSP, SU.selfTest() must score 100 % (plan §15.7). */
async function quizCheck() {
  const quizzes = [];
  const tmp = mkdtempSync(path.join(tmpdir(), "su-inline-"));
  try {
    for (const p of await packs()) {
      for (const t of p.pack.tasks) {
        if (t?.type !== "html" || !t.payload) continue;
        const statIds = Array.isArray(t.statIds) ? t.statIds : [];
        const label = `${p.name}/${t.key}`;
        if (typeof t.payload.file === "string") quizzes.push({ file: path.join(p.dir, t.payload.file), statIds, label });
        else if (typeof t.payload.html === "string") {
          const file = path.join(tmp, `${quizzes.length}.html`);
          writeFileSync(file, t.payload.html);
          quizzes.push({ file, statIds, label });
        }
      }
    }
    if (!quizzes.length) return true;
    const r = await runEntry("scripts/quiz-check-entry.ts", { quizzes, shots: shots ? path.resolve(shots) : undefined, root: ROOT });
    console.log("\nhtml quizzes in headless Chrome (scripts/quiz-check-entry.ts):");
    console.log(r.text);
    return r.ok;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Packs with calc tasks also go through scripts/calc-check.py (sympy, plan §15.6). */
async function sympyCheck() {
  const files = (await packs()).filter((p) => p.pack.tasks.some((t) => t?.type === "calc")).map((p) => p.file);
  if (!files.length) return true;
  const script = fileURLToPath(new URL("./calc-check.py", import.meta.url));
  const r = spawnSync("python3", [script, ...files], { encoding: "utf8" });
  console.log("\nsympy check of the calc tasks (scripts/calc-check.py):");
  console.log(`${r.stdout ?? ""}${r.stderr ?? ""}`.trimEnd() || String(r.error ?? "no output"));
  return r.status === 0;
}
