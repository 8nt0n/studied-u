// Exam analysis, the AI part (plan §7.3): prompt, mapping of temp ids, per-stat scores, exam tasks. Pure.

import type { Attachment } from "../ai/types";
import type { AIRouter } from "../ai/router";
import type { AtomicStat } from "../model/stat";
import type { Task } from "../model/task";
import { EXAM_ANALYSIS_SCHEMA, EXAM_ANALYSIS_SYSTEM, type ExamAnalysisResponse } from "../prompts/exam-analysis";
import { hashText } from "../scan/hash";
import { AiJobError } from "../stats/jobs";
import { generatedPayload, type RejectedTask } from "../tasks/ai";
import { validateTask } from "../tasks/validate";
import { tr } from "../i18n";
import { contentLang, systemIn } from "../i18n/ai";

export const EXAM_ANALYSIS_JOB = "exam_analysis";
/** Pages sent per analysis: images cost tokens. */
export const EXAM_PAGE_LIMIT = 8;
/** Longest side of a page image; handwriting needs about this much. */
export const EXAM_IMAGE_SIDE = 1400;
/** Stats listed in the prompt (scope, or the subject's stats when the scope is empty). */
export const EXAM_MAX_STATS = 150;

export const ANALYZABLE_RE = /\.(pdf|png|jpe?g|webp)$/i;

/** Size to draw an image at: longest side ≤ max, never upscaled. */
export function fitSize(width: number, height: number, max = EXAM_IMAGE_SIDE): { width: number; height: number; scale: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale), scale };
}

export function pageLimitWarning(total: number, limit = EXAM_PAGE_LIMIT): string | null {
  return total > limit ? tr("Only the first {limit} of {n} pages were analyzed. Upload the rest as a separate exam or remove pages.", { limit, n: total }) : null;
}

export interface ExamQuestion {
  label: string;
  summary: string;
  got: number | null;
  max: number | null;
  comment: string | null;
  operator: string | null;
  statIds: string[];
}

export interface ExamInput {
  examId: string;
  title: string;
  date: string;
  subjectId: string;
  subjectName: string;
  /** Scope stats (or the subject's), plus the subject's skill stats. */
  stats: readonly Pick<AtomicStat, "id" | "text" | "kind">[];
  images: readonly Attachment[];
}

export function buildExamPrompt(input: ExamInput): { prompt: string; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  const L = [`Exam: ${input.title} (${input.date}), subject ${input.subjectName}.`, `${input.images.length} page image(s) follow.`, "", "Stats:"];
  // Skills first: past the limit the model would not see them and word them anew.
  const listed = [...input.stats.filter((s) => s.kind === "skill"), ...input.stats.filter((s) => s.kind !== "skill")];
  listed.slice(0, EXAM_MAX_STATS).forEach((s, i) => {
    const id = `s${i + 1}`;
    ids.set(id, s.id);
    L.push(`[${id}] ${s.text}${s.kind === "skill" ? " (skill)" : ""}`);
  });
  if (!input.stats.length) L.push("(none yet: leave question stats empty)");
  return { prompt: L.join("\n"), ids };
}

/** Same label however it is written: "Aufgabe 1 a)" = "1a". */
export const normLabel = (s: string) => s.toLowerCase().replace(/aufgabe|nr\.?/g, "").replace(/[^a-z0-9]/g, "");

/** True when points were lost (or the question got none at all). */
export const lostPoints = (q: Pick<ExamQuestion, "got" | "max">) => q.got !== null && q.max !== null && q.got < q.max;

/** Per-stat score 0–1: points got / possible over all questions of the stat. Questions without points don't count. */
export function statScores(questions: readonly ExamQuestion[]): Record<string, number> {
  const sum = new Map<string, { got: number; max: number }>();
  for (const q of questions) {
    if (q.got === null || q.max === null || q.max <= 0) continue;
    for (const id of new Set(q.statIds)) {
      const s = sum.get(id) ?? { got: 0, max: 0 };
      s.got += Math.min(q.got, q.max);
      s.max += q.max;
      sum.set(id, s);
    }
  }
  const out: Record<string, number> = {};
  for (const [id, s] of [...sum].sort(([a], [b]) => (a < b ? -1 : 1))) out[id] = Math.round((s.got / s.max) * 1000) / 1000;
  return out;
}

/** Raw questions → questions with real stat ids; `ids` must already hold the skills (k1 → stat id). */
export function mapQuestions(res: ExamAnalysisResponse, ids: ReadonlyMap<string, string>): ExamQuestion[] {
  const skillsOf = (label: string) => res.skills.filter((k) => k.questions.some((q) => normLabel(q) === normLabel(label))).map((k) => k.id);
  return res.questions.map((q) => {
    const statIds = [...new Set([...q.stats, ...skillsOf(q.label)].map((x) => ids.get(x.trim())).filter((x): x is string => !!x))];
    return { label: q.label.trim(), summary: q.summary.trim(), got: q.got ?? null, max: q.max ?? null, comment: q.comment?.trim() || null, operator: q.operator?.trim() || null, statIds };
  });
}

/** Stable per exam and question, so a re-run replaces instead of duplicating. */
export function examTaskId(examId: string, label: string): string {
  return `exam-${hashText(`${examId}\n${normLabel(label)}`)}`;
}

/** Model tasks → validated bank tasks: only for questions with lost points, one per question. */
export function mapExamTasks(res: ExamAnalysisResponse, questions: readonly ExamQuestion[], ids: ReadonlyMap<string, string>, o: { examId: string; created?: string }): { tasks: Task[]; rejected: RejectedTask[] } {
  const tasks: Task[] = [];
  const rejected: RejectedTask[] = [];
  res.tasks.forEach((g, index) => {
    const q = questions.find((x) => normLabel(x.label) === normLabel(g.question));
    const problems: string[] = [];
    if (!q || !lostPoints(q)) problems.push(`question ${g.question}: no lost points`);
    const statIds = [...new Set(g.stats.map((s) => ids.get(s.trim())).filter((x): x is string => !!x))];
    if (!statIds.length) problems.push(`unknown stats ${JSON.stringify(g.stats)}`);
    const { type, payload } = generatedPayload({ ...g, question: g.exam_question });
    const id = examTaskId(o.examId, g.question);
    if (tasks.some((t) => t.id === id)) problems.push("second task for the question");
    const task = { id, type, statIds, level: g.level === 1 ? 1 : 2, estSeconds: Math.min(600, Math.max(5, Math.round(g.seconds || 120))), payload, source: "exam", origin: { examId: o.examId } } as Task;
    if (o.created) task.created = o.created;
    problems.push(...validateTask(task));
    if (problems.length) rejected.push({ index, type: g.type, problems });
    else tasks.push(task);
  });
  return { tasks, rejected };
}

export interface ExamRun {
  value: ExamAnalysisResponse;
  ids: Map<string, string>;
  provider: string;
  costUsd: number;
  usages: { inTokens: number; outTokens: number }[];
  /** Calls made, for the report. */
  calls: number;
  warnings: string[];
}

type Router = Pick<AIRouter, "generateJSON"> & Partial<Pick<AIRouter, "triggerWord">>;

/**
 * Sends the pages. The scan can only be checked for trigger words after reading it, so a hit in the answer means
 * Gemini does it again (plan §9.3); if that fails, no tasks come out of it.
 */
export async function runExamAnalysis(router: Router, input: ExamInput): Promise<ExamRun> {
  const { prompt, ids } = buildExamPrompt(input);
  const req = { system: systemIn(EXAM_ANALYSIS_SYSTEM, contentLang(input.subjectId, prompt)), prompt, schema: EXAM_ANALYSIS_SCHEMA, files: [...input.images] };
  const r = await router.generateJSON<ExamAnalysisResponse>(EXAM_ANALYSIS_JOB, req, { subject: input.subjectId });
  if (!r.ok) throw new AiJobError(EXAM_ANALYSIS_JOB, r);
  const run: ExamRun = { value: r.value, ids, provider: r.provider ?? "?", costUsd: r.costUsd, usages: r.usages, calls: 1, warnings: [] };
  const word = r.provider === "deepseek" ? await router.triggerWord?.(JSON.stringify(r.value)) : null;
  if (word) {
    const again = await router.generateJSON<ExamAnalysisResponse>(EXAM_ANALYSIS_JOB, req, { subject: input.subjectId, only: "gemini" });
    run.calls++;
    if (again.ok) Object.assign(run, { value: again.value, provider: again.provider ?? "gemini", costUsd: run.costUsd + again.costUsd, usages: [...run.usages, ...again.usages] });
    else {
      run.value = { ...r.value, tasks: [] };
      run.warnings.push(tr("This exam touches a topic that only Gemini may handle, and Gemini could not be reached, so no practice tasks were made."));
    }
  }
  return run;
}
