// AI jobs around tasks (plan §4.3, §9.2): generate_tasks, grade_short, explain, podcast_script. Prompt building and
// response mapping are pure; `run*` call the router. Generated tasks pass validation + sanity checks (validate.ts) or are
// dropped with their problems. Prompts: src/core/prompts/{generate-tasks,grade-short,explain-stat,podcast-script}.ts.

import type { AIRouter, RoutedResult } from "../ai/router";
import type { AtomicStat } from "../model/stat";
import type { PodcastPayload, Task, TaskLevel, TaskPayloads } from "../model/task";
import { EXPLAIN_SCHEMA, EXPLAIN_SYSTEM, type ExplainResponse } from "../prompts/explain-stat";
import { GENERATE_SCHEMA, GENERATE_SYSTEM, type GeneratedTask, type GenerateResponse } from "../prompts/generate-tasks";
import { GRADE_SHORT_SCHEMA, GRADE_SHORT_SYSTEM, type GradeShortResponse } from "../prompts/grade-short";
import { PODCAST_SCHEMA, PODCAST_SYSTEM, type PodcastResponse } from "../prompts/podcast-script";
import { hashText } from "../scan/hash";
import { AiJobError } from "../stats/jobs";
import { cleanText } from "./markup";
import { validatePayload } from "./validate";
import { answerLang, contentLang, systemIn } from "../i18n/ai";

type Router = Pick<AIRouter, "generateJSON">;

export interface TaskSource {
  file: string;
  headingPath: readonly string[];
  /** Block text (plain). */
  text: string;
}

export interface GenerateStat {
  stat: Pick<AtomicStat, "id" | "text" | "kind" | "tier">;
  source: TaskSource | null;
  /** Levels wanted, one task each. Default [0, 1, 2]. */
  levels?: readonly TaskLevel[];
}

export interface GenerateInput {
  subject: string;
  stats: readonly GenerateStat[];
  /** Short texts of tasks these stats already have (avoid duplicates). */
  existing?: readonly string[];
  /** How the subject's teacher sets exams (core/exams/profile.ts); used for level-2 tasks. */
  teacherProfile?: string | null;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)} …` : s);

/** Max stats per generate request (a note batch is split). */
export const GENERATE_BATCH = 8;

export function buildGeneratePrompt(input: GenerateInput): { prompt: string; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  const blocks = new Map<string, { src: TaskSource; tag: string }>();
  const L = [`Subject: ${input.subject}`, ""];
  // Stats sharing a block reference it once.
  for (const g of input.stats) {
    if (!g.source) continue;
    const k = `${g.source.file}\n${g.source.text}`;
    if (!blocks.has(k)) blocks.set(k, { src: g.source, tag: `b${blocks.size + 1}` });
  }
  if (blocks.size) {
    L.push("Source blocks:");
    for (const { src, tag } of blocks.values()) {
      const heading = src.headingPath.join(" › ");
      L.push(`[${tag}] (note: ${(src.file.split("/").pop() ?? src.file).replace(/\.md$/, "")}${heading ? `, heading: ${heading}` : ""})`, clip(src.text, 2500), "");
    }
  }
  L.push("Stats (write one task per listed level):");
  input.stats.forEach((g, i) => {
    const id = `s${i + 1}`;
    ids.set(id, g.stat.id);
    const b = g.source ? blocks.get(`${g.source.file}\n${g.source.text}`)!.tag : "none";
    const levels = [...new Set(g.levels ?? [0, 1, 2])].sort();
    L.push(`[${id}] ${g.stat.text} (kind: ${g.stat.kind}, tier: ${g.stat.tier}, block: ${b}, levels: ${levels.join(", ")})`);
  });
  if (input.existing?.length) {
    L.push("", "Existing tasks (do not repeat them):");
    for (const e of input.existing.slice(0, 20)) L.push(`- ${clip(e, 160)}`);
  }
  if (input.teacherProfile) L.push("", "This teacher's exams (write level-2 tasks in this style, same Operatoren and question types):", input.teacherProfile);
  return { prompt: L.join("\n"), ids };
}

/** One generated object → payload of its type (fields of other types ignored). */
export function generatedPayload(g: GeneratedTask): { type: GeneratedTask["type"]; payload: unknown } {
  // The model sometimes writes "Molek&uuml;l" or <b>…</b>: stored text gets plain characters (markdown stays).
  const c = (s: string) => cleanText(s).trim();
  const q = c(g.question ?? "");
  switch (g.type) {
    case "mc": {
      const p: TaskPayloads["mc"] = { question: q, options: (g.options ?? []).map(c), correct: g.correct ?? [] };
      if (g.explanation?.trim()) p.explanation = c(g.explanation);
      return { type: "mc", payload: p };
    }
    case "cloze":
      return {
        type: "cloze",
        payload: {
          text: c(g.text ?? ""),
          gaps: (g.gaps ?? []).map((x) => {
            const answer = c(x.answer);
            const variants = (x.variants ?? []).map(c).filter((v) => v && v !== answer);
            return variants.length ? { answer, variants } : { answer };
          }),
        },
      };
    case "match":
      return { type: "match", payload: { ...(q ? { prompt: q } : {}), pairs: (g.pairs ?? []).map((p) => ({ left: c(p.left), right: c(p.right) })) } };
    case "order":
      return { type: "order", payload: { prompt: q, steps: (g.steps ?? []).map(c) } };
    case "numeric": {
      const answers = g.answers ?? [];
      const p: TaskPayloads["numeric"] = { question: q, answers };
      if (answers.length > 1) p.set = true;
      if (g.tolerance !== undefined) p.tolerance = g.tolerance;
      if (g.unit?.trim()) p.unit = c(g.unit);
      return { type: "numeric", payload: p };
    }
    case "short":
      return { type: "short", payload: { question: q, rubric: (g.rubric ?? []).map(c).filter(Boolean), modelAnswer: c(g.modelAnswer ?? "") } };
  }
}

export interface RejectedTask {
  index: number;
  type: string;
  problems: string[];
}

/** Stable id from type, stats and content: the same task generated again keeps its id (no duplicate in the bank). */
export function aiTaskId(type: string, statIds: readonly string[], payload: unknown): string {
  return `ai-${hashText(`${type}\n${[...statIds].sort().join(",")}\n${JSON.stringify(payload)}`)}`;
}

export function mapGenerated(res: GenerateResponse, ids: ReadonlyMap<string, string>, created?: string): { tasks: Task[]; rejected: RejectedTask[] } {
  const tasks: Task[] = [];
  const rejected: RejectedTask[] = [];
  res.tasks.forEach((g, index) => {
    const statIds = [...new Set(g.stats.map((s) => ids.get(s.trim())).filter((x): x is string => !!x))];
    const problems: string[] = [];
    if (!statIds.length) problems.push(`unknown stats ${JSON.stringify(g.stats)}`);
    const level = g.level === 0 || g.level === 1 || g.level === 2 ? (g.level) : null;
    if (level === null) problems.push(`level ${g.level}`);
    const { type, payload } = generatedPayload(g);
    problems.push(...validatePayload(type, payload));
    if (problems.length) return void rejected.push({ index, type: g.type, problems });
    const id = aiTaskId(type, statIds, payload);
    if (tasks.some((t) => t.id === id)) return;
    const estSeconds = Math.min(600, Math.max(5, Math.round(g.seconds || 30)));
    const t = { id, type, statIds, level: level!, estSeconds, payload, source: "ai" } as Task;
    if (created) t.created = created;
    tasks.push(t);
  });
  return { tasks, rejected };
}

export interface GenerateRun {
  tasks: Task[];
  rejected: RejectedTask[];
  results: RoutedResult<GenerateResponse>[];
  /** Requested stats that got no task (the model skipped them, e.g. because their source block is unusable). */
  skipped: string[];
}

/** Generates tasks for the stats (split into requests of GENERATE_BATCH stats). Throws AiJobError on failure. */
export async function runGenerateTasks(router: Router, input: GenerateInput, o: { created?: string; subjectId?: string } = {}): Promise<GenerateRun> {
  const run: GenerateRun = { tasks: [], rejected: [], results: [], skipped: [] };
  for (let i = 0; i < input.stats.length; i += GENERATE_BATCH) {
    const part = { ...input, stats: input.stats.slice(i, i + GENERATE_BATCH) };
    const { prompt, ids } = buildGeneratePrompt(part);
    const r = await router.generateJSON<GenerateResponse>("generate_tasks", { system: systemIn(GENERATE_SYSTEM, contentLang(o.subjectId, prompt)), prompt, schema: GENERATE_SCHEMA }, o.subjectId ? { subject: o.subjectId } : {});
    run.results.push(r);
    if (!r.ok) throw new AiJobError("generate_tasks", r);
    const m = mapGenerated(r.value, ids, o.created);
    run.tasks.push(...m.tasks.filter((t) => !run.tasks.some((x) => x.id === t.id)));
    run.rejected.push(...m.rejected);
  }
  const covered = new Set(run.tasks.flatMap((t) => t.statIds));
  run.skipped = input.stats.map((g) => g.stat.id).filter((id) => !covered.has(id));
  return run;
}

/** One-line description of a task for the "existing tasks" list of a prompt. */
export function taskSummary(t: Task): string {
  switch (t.type) {
    case "flashcard":
      return `flashcard: ${t.payload.front}`;
    case "mc":
    case "numeric":
    case "short":
    case "calc":
      return `${t.type}: ${t.payload.question}`;
    case "cloze":
      return `cloze: ${t.payload.text}`;
    case "match":
      return `match: ${t.payload.pairs.map((p) => p.left).join(", ")}`;
    case "order":
      return `order: ${t.payload.prompt}`;
    case "label":
      return `label: ${t.payload.boxes.map((b) => b.answer).join(", ")}`;
    case "explain":
      return `explain: ${t.payload.title}`;
    case "podcast":
      return `podcast: ${t.payload.title}`;
    case "html":
      return "html quiz";
  }
}

// ---------------------------------------------------------------------------------------------------------------
// grade_short

export type ShortVerdict = "met" | "partly" | "missing";
export const VERDICT_SCORE: Record<ShortVerdict, number> = { met: 1, partly: 0.5, missing: 0 };

export type ShortGrade =
  | { ok: true; score: number; feedback: string; points: { rubric: string; verdict: ShortVerdict }[]; result?: RoutedResult<GradeShortResponse> }
  /** No AI (offline, no key, all providers failed): show the model answer, the user rates themselves (grade.ts). */
  | { ok: false; selfRating: true; modelAnswer: string; rubric: string[]; reason: string };

export function buildGradeShortPrompt(p: TaskPayloads["short"], answer: string): string {
  const L = ["Question:", p.question, "", "Rubric (key points):"];
  p.rubric.forEach((r, i) => L.push(`[k${i + 1}] ${r}`));
  L.push("", "Model answer (for reference):", p.modelAnswer, "", "Student answer:", "<<<", clip(answer.trim(), 4000) || "(empty)", ">>>");
  return L.join("\n");
}

/** Score = mean over the rubric (met 1, partly 0.5, missing 0); points the model skipped count as missing. */
export function mapGradeShort(p: TaskPayloads["short"], res: GradeShortResponse): { score: number; points: { rubric: string; verdict: ShortVerdict }[] } {
  const points = p.rubric.map((rubric, i) => {
    const v = res.points.find((x) => x.id.trim() === `k${i + 1}`)?.verdict;
    return { rubric, verdict: (v && v in VERDICT_SCORE ? v : "missing") };
  });
  const score = points.length ? points.reduce((s, x) => s + VERDICT_SCORE[x.verdict], 0) / points.length : 0;
  return { score: Math.round(score * 1000) / 1000, points };
}

/** Grades a short answer with the AI; never throws for AI trouble (falls back to self-rating). */
export async function gradeShort(router: Router, p: TaskPayloads["short"], answer: string, subjectId?: string): Promise<ShortGrade> {
  const fallback = (reason: string): ShortGrade => ({ ok: false, selfRating: true, modelAnswer: p.modelAnswer, rubric: [...p.rubric], reason });
  if (!answer.trim()) return { ok: true, score: 0, feedback: "Keine Antwort.", points: p.rubric.map((rubric) => ({ rubric, verdict: "missing" })) };
  let r: RoutedResult<GradeShortResponse>;
  try {
    r = await router.generateJSON<GradeShortResponse>("grade_answer", { system: systemIn(GRADE_SHORT_SYSTEM, answerLang(subjectId)), prompt: buildGradeShortPrompt(p, answer), schema: GRADE_SHORT_SCHEMA }, subjectId ? { subject: subjectId } : {});
  } catch (e) {
    return fallback(String(e));
  }
  if (!r.ok) return fallback(`${r.reason}: ${r.detail}`);
  const m = mapGradeShort(p, r.value);
  return { ok: true, ...m, feedback: r.value.feedback.trim(), result: r };
}

// ---------------------------------------------------------------------------------------------------------------
// explain

export function buildExplainPrompt(stat: Pick<AtomicStat, "text" | "kind">, source: TaskSource | null, subject: string): string {
  const L = [`Subject: ${subject}`, `Stat: ${stat.text} (kind: ${stat.kind})`, ""];
  if (source) {
    const heading = source.headingPath.join(" › ");
    L.push(`Source block (note: ${(source.file.split("/").pop() ?? source.file).replace(/\.md$/, "")}${heading ? `, heading: ${heading}` : ""}):`, clip(source.text, 3000));
  } else L.push("Source block: (none)");
  return L.join("\n");
}

/** Mini lesson for one stat, as an `explain` task (level 0, id stable per stat + content). Throws AiJobError. */
export async function runExplain(
  router: Router,
  stat: Pick<AtomicStat, "id" | "text" | "kind">,
  source: TaskSource | null,
  o: { subject: string; subjectId?: string; created?: string },
): Promise<{ task: Task & { type: "explain" }; result: RoutedResult<ExplainResponse> }> {
  const r = await router.generateJSON<ExplainResponse>("explain", { system: systemIn(EXPLAIN_SYSTEM, answerLang(o.subjectId)), prompt: buildExplainPrompt(stat, source, o.subject), schema: EXPLAIN_SCHEMA }, o.subjectId ? { subject: o.subjectId } : {});
  if (!r.ok) throw new AiJobError("explain", r);
  const payload = { title: r.value.title.trim(), markdown: r.value.markdown.trim() };
  const words = payload.markdown.split(/\s+/).length;
  const task: Task & { type: "explain" } = {
    id: `explain-${stat.id}-${hashText(payload.markdown).slice(0, 6)}`,
    type: "explain",
    statIds: [stat.id],
    level: 0,
    estSeconds: Math.max(20, Math.round(words / 3)),
    payload,
    source: "ai",
  };
  if (o.created) task.created = o.created;
  return { task, result: r };
}

// ---------------------------------------------------------------------------------------------------------------
// podcast_script

export type PodcastScript = Pick<PodcastPayload, "title" | "points" | "turns">;

/** Model output → payload parts. Formatting left in a turn would be read out loud. */
export function mapPodcastScript(r: PodcastResponse): PodcastScript {
  const turns = r.turns
    .map((t): PodcastScript["turns"][number] => ({ speaker: t.speaker === "Tom" ? 1 : 0, text: t.text.replace(/[*_#`]/g, "").replace(/\s+/g, " ").trim() }))
    .filter((t) => t.text);
  const last = Math.max(0, turns.length - 1);
  return { title: r.title.trim(), turns, points: r.points.map((p) => ({ text: p.text.trim(), turn: Math.min(last, Math.max(0, p.turn)) })) };
}

/** Throws AiJobError. The speech is a separate step (core/podcast/build.ts). */
export async function runPodcastScript(router: Router, stat: Pick<AtomicStat, "text" | "kind">, source: TaskSource | null, o: { subject: string; subjectId?: string }): Promise<PodcastScript> {
  const r = await router.generateJSON<PodcastResponse>("podcast_script", { system: systemIn(PODCAST_SYSTEM, answerLang(o.subjectId)), prompt: buildExplainPrompt(stat, source, o.subject), schema: PODCAST_SCHEMA }, o.subjectId ? { subject: o.subjectId } : {});
  if (!r.ok) throw new AiJobError("podcast_script", r);
  return mapPodcastScript(r.value);
}
