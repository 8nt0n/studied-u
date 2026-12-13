/**
 * Bundled by scripts/task-eval.mjs: one call each for generate_tasks, grade_answer, group_topics, resolve_scope and
 * explain, on what the real pipeline would feed them. Stats come from RECORDED extractions (no call): the generate
 * input stays the Gemini-extracted one (task-inputs/generate.json), so both providers' tasks are comparable; group and
 * scope use the DeepSeek stats of Woche 1. Inputs are saved to tests/fixtures/ai/task-inputs/ for the replay tests.
 * Keys are never printed.
 */
import "./node-window";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createAiLayer } from "../src/ai/create";
import { replayTransport, type ReplayMode } from "../src/ai/replay";
import { fetchTransport } from "./fetch-transport";
import { defaultSharedSettings } from "../src/core/model/settings";
import type { TaskPayloads } from "../src/core/model/task";
import { runExtraction, runGrouping, type ExtractNoteInput, type GroupInput } from "../src/core/stats/jobs";
import { gradeShort, runExplain, runGenerateTasks, type GenerateInput } from "../src/core/tasks/ai";
import { runResolveScope, type ResolveScopeInput, type ScopeNode } from "../src/core/events/scope";
import { FileReplayStore } from "./lib/replay-files";

export const TASK_INPUTS_DIR = "task-inputs";

/** A partly right answer (mixes up the minimum disk count), to see whether the grader is fair and specific. */
export const STUDENT_ANSWER = "Bei RAID 5 werden die Daten auf mehrere Platten verteilt und es gibt Paritätsinformationen. Wenn eine Platte kaputt geht, kann man die Daten wiederherstellen. Man braucht mindestens 2 Platten.";

export async function run(o: { geminiKey: string; deepseekKey: string; fixturesDir: string; mode: ReplayMode }) {
  const shared = defaultSharedSettings();
  shared.ai.timeoutMs = 240_000;
  let realCalls = 0;
  const counting = async (req: Parameters<typeof fetchTransport>[0]) => {
    realCalls++;
    return fetchTransport(req);
  };
  const store = new FileReplayStore(o.fixturesDir);
  const layer = (mode: ReplayMode, keys: { deepseek: string; gemini: string } = { deepseek: o.deepseekKey, gemini: o.geminiKey }) =>
    createAiLayer({
      transport: replayTransport(store, { mode, inner: counting }),
      keys: { deepseek: () => keys.deepseek || null, gemini: () => keys.gemini || null },
      settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
    });

  // 1. Stats of the RAID note from the recorded extraction (replay only).
  const { input } = JSON.parse(readFileSync(join(o.fixturesDir, "extract-inputs", "1.json"), "utf8")) as { input: ExtractNoteInput };
  const ex = await runExtraction(layer("replay", { deepseek: "", gemini: "replay" }).router, input, { maxChunkChars: 24_000 });
  const byHash = new Map(input.blocks.map((b) => [b.hash, b]));
  const all = [...ex.stats].flatMap(([h, list]) => list.map((s, i) => ({ s, b: byHash.get(h)!, i })));
  const pick = (re: RegExp) => all.find((x) => re.test(x.s.text));
  const chosen = [pick(/RAID 1\b|Spiegel/i), pick(/RAID 5\b|Parität/i)].filter((x): x is (typeof all)[number] => !!x);
  for (const x of all) if (chosen.length < 2 && !chosen.includes(x)) chosen.push(x);

  const gen: GenerateInput = {
    subject: "Informatik Systeme LK",
    stats: chosen.map((x, i) => ({
      stat: { id: `eval${i + 1}`, text: x.s.text, kind: x.s.kind, tier: x.s.tier },
      source: { file: input.file, headingPath: x.b.headingPath, text: x.b.text },
    })),
  };
  mkdirSync(join(o.fixturesDir, TASK_INPUTS_DIR), { recursive: true });
  writeFileSync(join(o.fixturesDir, TASK_INPUTS_DIR, "generate.json"), JSON.stringify(gen, null, 1) + "\n");

  // 2. Generate (1 call) and 3. grade one short answer (1 call).
  const ai = layer(o.mode).router;
  const g = await runGenerateTasks(ai, gen);
  // The saved answer key stays: the rubric of the fallback question is what the replay test checks.
  const gradePath = join(o.fixturesDir, TASK_INPUTS_DIR, "grade.json");
  const short = (JSON.parse(readFileSync(gradePath, "utf8")) as { payload: TaskPayloads["short"] }).payload;
  const grade = await gradeShort(ai, short, STUDENT_ANSWER);
  // tests/tasks/task-replay.test.ts replays the grading only once a recording exists.
  if (grade.ok) writeFileSync(join(o.fixturesDir, TASK_INPUTS_DIR, "grade.recorded"), `${new Date().toISOString()}\n`);

  // 4. Group the DeepSeek stats of Woche 1 (1 call).
  const w1 = JSON.parse(readFileSync(join(o.fixturesDir, "extract-inputs", "0.json"), "utf8")) as { input: ExtractNoteInput; maxChunkChars: number };
  const w1ex = await runExtraction(layer("replay", { deepseek: "replay", gemini: "" }).router, w1.input, { maxChunkChars: w1.maxChunkChars });
  const w1stats = [...w1ex.stats].flatMap(([, list]) => list.map((s) => s.text)).map((text, i) => ({ id: `w${i + 1}`, text, file: w1.input.file }));
  const group: GroupInput = { subject: "Informatik Systeme LK", area: null, preferred: [], stats: w1stats };
  writeFileSync(join(o.fixturesDir, TASK_INPUTS_DIR, "group.json"), JSON.stringify(group, null, 1) + "\n");
  const grouped = await runGrouping(ai, group);

  // 5. Resolve an informal exam description against that tree, plus an unrelated topic (1 call).
  const leaf = (id: string, label: string): ScopeNode => ({ id, label, mastery: 0, statIds: [id], statId: id, children: [] });
  const tops = new Map<string, ScopeNode>();
  for (const st of w1stats) {
    const top = grouped.paths[st.id]?.[0] ?? "Ohne Thema";
    const node: ScopeNode = tops.get(top) ?? { id: `t/${top}`, label: top, mastery: 0, statIds: [], children: [] };
    node.statIds = [...node.statIds, st.id];
    node.children = [...node.children, leaf(st.id, st.text)];
    tops.set(top, node);
  }
  const raidIds = all.slice(0, 4).map((x, i) => leaf(`r${i + 1}`, x.s.text));
  const tree = [...tops.values(), { id: "t/RAID", label: "RAID", mastery: 0, statIds: raidIds.map((n) => n.id), children: raidIds }];
  const scope: ResolveScopeInput = {
    title: "Klausur Softwaretechnik",
    date: "2026-11-16",
    subjectName: "Informatik Systeme LK",
    description: "Die Vorgehensmodelle, also Wasserfall, V-Modell und so, plus was Software von Hardware unterscheidet. XP lässt er weg, RAID kommt auch nicht dran.",
    tree,
  };
  writeFileSync(join(o.fixturesDir, TASK_INPUTS_DIR, "scope.json"), JSON.stringify(scope, null, 1) + "\n");
  const scoped = await runResolveScope(ai, scope);

  // 6. Mini lesson for the RAID 1 stat (1 call).
  const explainInput = gen.stats[0]!;
  writeFileSync(join(o.fixturesDir, TASK_INPUTS_DIR, "explain.json"), JSON.stringify(explainInput, null, 1) + "\n");
  const explained = await runExplain(ai, explainInput.stat, explainInput.source, { subject: gen.subject, created: "2026-10-30" });

  return {
    realCalls,
    stats: gen.stats.map((s) => s.stat.text),
    tasks: g.tasks,
    rejected: g.rejected,
    usages: g.results.flatMap((r) => r.usages),
    attempts: g.results.map((r) => r.attempts),
    short,
    grade: grade.ok ? { score: grade.score, feedback: grade.feedback, points: grade.points } : grade,
    group: { paths: Object.fromEntries(w1stats.map((st) => [st.text.slice(0, 70), grouped.paths[st.id]?.join(" › ")])), usages: grouped.results.flatMap((r) => r.usages), attempts: grouped.results.map((r) => r.attempts) },
    scope: { description: scope.description, picked: scoped.statIds.map((id) => w1stats.find((st) => st.id === id)?.text.slice(0, 70) ?? id), unknown: scoped.unknown, note: scoped.result.ok ? scoped.result.value.note : null, usages: scoped.result.usages, attempts: scoped.result.attempts },
    explain: { payload: explained.task.payload, usages: explained.result.usages, attempts: explained.result.attempts },
  };
}
