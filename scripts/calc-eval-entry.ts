/**
 * Bundled by scripts/calc-eval.mjs. P4 eval (plan §15.8: "none of 30 test tasks has a wrong reference after the
 * check"): generate_calc on real method and formula stats of a calculation subject in a vault, each at levels 1 and 2.
 * Tasks that pass the plugin's own check (core/calc/generate.ts) go to <out>/pack.json for scripts/calc-check.py
 * (sympy, stricter); everything else is listed with its problems in <out>/report.json. Responses are recorded under
 * tests/fixtures/ai/calc-gen, so a re-run replays them at no cost. Keys are never printed.
 */
import "./node-window";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createAiLayer } from "../src/ai/create";
import { replayTransport, type ReplayMode } from "../src/ai/replay";
import { fetchTransport } from "./fetch-transport";
import { CALC_KINDS, CALC_LEVELS, GENERATE_CALC_BATCH, runGenerateCalc, type CalcStatRequest, type GenerateCalcRun } from "../src/core/calc/generate";
import { defaultSharedSettings } from "../src/core/model/settings";
import type { AtomicStat } from "../src/core/model/stat";
import type { CalcPayload, Task } from "../src/core/model/task";
import { extractBlocks } from "../src/core/scan/blocks";
import { approximateSections } from "../src/core/scan/markdown";
import { STATS_PATH, STATS_SPEC } from "../src/core/stats/store";
import { decodeVersioned } from "../src/core/storage/json";
import { FolderStorage } from "./lib/folder-storage";
import { FileReplayStore } from "./lib/replay-files";

export interface CalcEvalInput {
  vault: string;
  dataFolder: string;
  subject: string;
  subjectName: string;
  /** Stats to use, each at levels 1 and 2. */
  count: number;
  deepseekKey: string;
  fixturesDir: string;
  mode: ReplayMode;
  out: string;
  /** Only list the chosen stats and whether their note block was found (no AI call). */
  dry?: boolean;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)} …` : s);

export async function run(o: CalcEvalInput): Promise<{ ok: boolean; text: string }> {
  const storage = new FolderStorage(path.join(o.vault, o.dataFolder));
  const { stats } = decodeVersioned(await storage.readText(STATS_PATH), STATS_SPEC, STATS_PATH).data;
  const pool = stats.filter((s) => s.subject === o.subject && s.status === "active" && CALC_KINDS.has(s.kind)).sort((a, b) => (`${a.file}\n${a.id}` < `${b.file}\n${b.id}` ? -1 : 1));
  if (!pool.length) return { ok: false, text: `no active methode/formel stats of ${o.subject}` };
  // Spread over the notes: every k-th stat of the sorted list.
  const step = Math.max(1, Math.floor(pool.length / o.count));
  const chosen = pool.filter((_, i) => i % step === 0).slice(0, o.count);

  const notes = new Map<string, ReturnType<typeof extractBlocks> | null>();
  const source = async (s: AtomicStat) => {
    if (!notes.has(s.file)) {
      try {
        const text = await fs.readFile(path.join(o.vault, s.file), "utf8");
        notes.set(s.file, extractBlocks({ path: s.file, text, ...approximateSections(text) }));
      } catch {
        notes.set(s.file, null);
      }
    }
    const b = notes.get(s.file)?.blocks.find((x) => x.anchor === s.anchor);
    return b ? { file: s.file, headingPath: b.headingPath, text: b.text } : null;
  };
  const requests: CalcStatRequest[] = [];
  for (const s of chosen) requests.push({ stat: s, source: await source(s), levels: CALC_LEVELS });
  if (o.dry) {
    const lines = requests.map((r) => `[${r.stat.id}] ${r.source ? "block" : "NO BLOCK"} · ${clip(r.stat.text, 100)} (${r.stat.kind}, ${(r.stat as AtomicStat).file.split("/").pop()})`);
    return { ok: true, text: [`${pool.length} methode/formel stats in ${o.subject}, chose ${requests.length}:`, ...lines].join("\n") };
  }

  const shared = defaultSharedSettings();
  shared.ai.timeoutMs = 300_000;
  let realCalls = 0;
  const counting = async (req: Parameters<typeof fetchTransport>[0]) => {
    realCalls++;
    return fetchTransport(req);
  };
  const { router } = createAiLayer({
    transport: replayTransport(new FileReplayStore(path.join(o.fixturesDir, "calc-gen")), { mode: o.mode, inner: counting }),
    keys: { deepseek: () => o.deepseekKey || null, gemini: () => null },
    settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
  });

  // One batch at a time, so a failed call loses only its batch.
  const created = "2026-11-28T18:00:00Z";
  const runs: (GenerateCalcRun | { error: string; stats: string[] })[] = [];
  for (let i = 0; i < requests.length; i += GENERATE_CALC_BATCH) {
    const part = requests.slice(i, i + GENERATE_CALC_BATCH);
    try {
      runs.push(await runGenerateCalc(router, { subject: o.subjectName, stats: part }, { created, subjectId: o.subject }));
    } catch (e) {
      runs.push({ error: String(e), stats: part.map((p) => p.stat.id) });
    }
  }
  const ok = runs.filter((r): r is GenerateCalcRun => !("error" in r));
  const tasks: Task[] = ok.flatMap((r) => r.tasks);
  const cost = ok.flatMap((r) => r.results).reduce((a, r) => a + (r.costUsd || 0), 0);
  const tokens = ok.flatMap((r) => r.results.flatMap((x) => x.usages)).reduce((a, u) => ({ in: a.in + u.inTokens, out: a.out + u.outTokens }), { in: 0, out: 0 });

  await fs.mkdir(o.out, { recursive: true });
  const pack = {
    version: 1,
    id: "calc-eval",
    title: "P4 eval: generated calc tasks",
    subject: o.subject,
    created,
    by: "claude",
    tasks: tasks.map((t, i) => ({ key: `t${String(i + 1).padStart(2, "0")}`, type: "calc", level: t.level, statIds: t.statIds, estSeconds: t.estSeconds, payload: t.payload })),
  };
  await fs.writeFile(path.join(o.out, "pack.json"), JSON.stringify(pack, null, 2) + "\n");
  const report = {
    requested: requests.length * CALC_LEVELS.length,
    passed: tasks.length,
    rejected: ok.flatMap((r) => r.rejected),
    skipped: ok.flatMap((r) => r.skipped),
    missing: ok.flatMap((r) => r.missing),
    errors: runs.filter((r) => "error" in r),
    calls: ok.reduce((a, r) => a + r.results.length, 0),
    realCalls,
    tokens,
    costUsd: Math.round(cost * 10000) / 10000,
  };
  await fs.writeFile(path.join(o.out, "report.json"), JSON.stringify(report, null, 2) + "\n");

  const L = [`${requests.length} stats × levels 1, 2 = ${report.requested} wanted; ${tasks.length} passed the check, ${report.rejected.length} rejected attempts, ${report.skipped.length} skipped, ${report.missing.length} missing, ${report.errors.length} failed batches`];
  L.push(`calls ${report.calls} (real ${realCalls}), tokens in ${tokens.in} / out ${tokens.out}, ~$${report.costUsd}`);
  for (const s of chosen) {
    L.push("", `[${s.id}] ${clip(s.text, 90)} (${s.kind})`);
    for (const l of CALC_LEVELS) {
      const t = tasks.find((x) => x.statIds[0] === s.id && x.level === l);
      const sk = report.skipped.find((x) => x.statId === s.id && x.level === l);
      if (t) {
        const p = t.payload as CalcPayload;
        L.push(`  L${l}: ${clip(p.question.replace(/\s+/g, " "), 150)}`, `      finals: ${p.final.map((f) => `${f.label} = ${f.value ?? f.expr}`).join("; ")} · checks: ${(p.checks ?? []).map((c) => c.kind).join(", ")}`);
      } else if (sk) L.push(`  L${l}: skipped (${clip(sk.reason, 120)})`);
      else L.push(`  L${l}: MISSING`);
    }
  }
  for (const r of report.rejected) L.push(`rejected ${r.key ?? "?"}: ${clip(r.problems.join("; "), 220)}`);
  for (const e of report.errors) L.push(`batch failed (${(e as { stats: string[] }).stats.join(", ")}): ${clip((e as { error: string }).error, 200)}`);
  return { ok: report.errors.length === 0, text: L.join("\n") };
}
