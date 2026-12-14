// Generated `calc` tasks (plan §15.6 source 2, step P4): method and formula stats of a calculation subject get concrete
// calculations from DeepSeek (router job generate_calc). Every task must pass the machine check (core/calc/check.ts,
// every final covered by a check); a stat level without a passing task is asked for once more with the problems, and
// what still fails is dropped. The caller falls back to generate_tasks for the stat levels in `missing`.

import type { AIRouter, RoutedResult } from "../ai/router";
import type { AtomicStat } from "../model/stat";
import type { CalcCheck, CalcFinal, CalcPayload, CalcStep, Task, TaskLevel } from "../model/task";
import { GENERATE_CALC_SCHEMA, GENERATE_CALC_SYSTEM, type GeneratedCalc, type GeneratedCalcCheck, type GenerateCalcResponse } from "../prompts/generate-calc";
import { AiJobError } from "../stats/jobs";
import { aiTaskId, type TaskSource } from "../tasks/ai";
import { validatePayload } from "../tasks/validate";
import { uncoveredFinals } from "./check";
import { contentLang, systemIn } from "../i18n/ai";

type Router = Pick<AIRouter, "generateJSON">;

/** Stat kinds that get calc tasks in a calculation subject (plan §15.6). */
export const CALC_KINDS: ReadonlySet<string> = new Set(["methode", "formel"]);
/** Levels the generator writes calc tasks for; level 0 stays with generate_tasks. */
export const CALC_LEVELS: readonly TaskLevel[] = [1, 2];
/** Stats per request: calc tasks are long, and thinking is on. */
export const GENERATE_CALC_BATCH = 4;

/** Family of a calc task: its variants share it (`payload.family`, else one of its own). Null for other types. */
export function calcFamily(t: Task): string | null {
  return t.type === "calc" ? (t.payload.family ?? `of:${t.id}`) : null;
}

/** Subjects with calculations (plan §15.9: Mathe first, WLR later). */
export function isCalcSubject(subjectId: string): boolean {
  return /^mathe(-|$)/.test(subjectId);
}

export interface CalcStatRequest {
  stat: Pick<AtomicStat, "id" | "text" | "kind" | "tier">;
  source: TaskSource | null;
  levels: readonly TaskLevel[];
}

export interface GenerateCalcInput {
  subject: string;
  stats: readonly CalcStatRequest[];
  /** Questions of tasks these stats already have (not to be repeated). */
  existing?: readonly string[];
  /** The student's known mistakes in this subject (skill stats, plan §15.6). */
  traps?: readonly string[];
  teacherProfile?: string | null;
  /** Retry: problems of the earlier attempt per `statId:level`. */
  failed?: ReadonlyMap<string, readonly string[]>;
  /** Repeatly: write the (single) requested task as a variant of this one, with other numbers. */
  variantOf?: Pick<CalcPayload, "question" | "steps">;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)} …` : s);
const key = (statId: string, level: number) => `${statId}:${level}`;

export function buildGenerateCalcPrompt(input: GenerateCalcInput): { prompt: string; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  const blocks = new Map<string, { src: TaskSource; tag: string }>();
  const L = [`Subject: ${input.subject}`, ""];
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
  L.push("Stats (one calculation per listed level):");
  input.stats.forEach((g, i) => {
    const id = `s${i + 1}`;
    ids.set(id, g.stat.id);
    const b = g.source ? blocks.get(`${g.source.file}\n${g.source.text}`)!.tag : "none";
    const levels = [...new Set(g.levels)].sort();
    L.push(`[${id}] ${g.stat.text} (kind: ${g.stat.kind}, block: ${b}, levels: ${levels.join(", ")})`);
    for (const l of levels) {
      const problems = input.failed?.get(key(g.stat.id, l));
      if (problems?.length) L.push(`  Your earlier level-${l} task for [${id}] failed the machine check: ${clip(problems.join("; "), 400)}. Write a new one and recompute every value.`);
    }
  });
  if (input.variantOf) {
    L.push(
      "",
      "Write the task as a VARIANT of the following one, which the student got wrong: the same method and the same kind of steps, but other numbers or another function, so that every final value changes.",
      `Original task: ${clip(input.variantOf.question, 600)}`,
      `Its reference steps: ${clip(input.variantOf.steps.map((s) => s.text).join(" | "), 900)}`,
    );
  }
  if (input.existing?.length) {
    L.push("", "Existing tasks (do not repeat them):");
    for (const e of input.existing.slice(0, 20)) L.push(`- ${clip(e, 160)}`);
  }
  if (input.traps?.length) {
    L.push("", "The student's known mistakes in this subject:");
    for (const t of input.traps.slice(0, 8)) L.push(`- ${clip(t, 160)}`);
  }
  if (input.teacherProfile) L.push("", "This teacher's exams (write level-2 tasks in this style):", input.teacherProfile);
  return { prompt: L.join("\n"), ids };
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const indexes = (v: unknown): number[] => (Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n)) : []);

function check(c: GeneratedCalcCheck): CalcCheck | null {
  const one = indexes(c.final)[0];
  const withFinal = <T extends CalcCheck>(x: T): T => (one === undefined ? x : { ...x, final: one });
  switch (c.kind) {
    case "root":
      return { kind: "root", f: str(c.f) ?? "", final: indexes(c.final) };
    case "solve":
      return { kind: "solve", lhs: str(c.lhs) ?? "", rhs: str(c.rhs) ?? "", final: indexes(c.final) };
    case "derivative":
      return withFinal({ kind: "derivative", f: str(c.f) ?? "" });
    case "antiderivative":
      return withFinal({ kind: "antiderivative", f: str(c.f) ?? "" });
    case "integral":
      return withFinal({ kind: "integral", f: str(c.f) ?? "", a: str(c.a) ?? "", b: str(c.b) ?? "" });
    case "limit": {
      const x: CalcCheck = { kind: "limit", f: str(c.f) ?? "", at: str(c.at) ?? "" };
      if (c.diverges === "+inf" || c.diverges === "-inf") x.diverges = c.diverges;
      else if (one !== undefined) x.final = one;
      if (c.side === "left" || c.side === "right") x.side = c.side;
      return x;
    }
    case "value":
      return withFinal({ kind: "value", expr: str(c.expr) ?? str(c.f) ?? "" });
    case "equal":
      return withFinal({ kind: "equal", a: str(c.a) ?? str(c.f) ?? "" });
    default:
      return null;
  }
}

/** One generated task → its payload (temp stat ids mapped; step stats limited to the task's own). */
export function generatedCalcPayload(g: GeneratedCalc, ids: ReadonlyMap<string, string>, statIds: readonly string[]): CalcPayload {
  const own = new Set(statIds);
  const steps = (g.steps ?? [])
    .map((s): CalcStep => {
      const step: CalcStep = { text: (s.text ?? "").trim() };
      if (typeof s.points === "number" && Number.isInteger(s.points) && s.points > 1) step.points = Math.min(s.points, 5);
      const sids = [...new Set((s.stats ?? []).map((x) => ids.get(String(x).trim())).filter((x): x is string => !!x && own.has(x)))];
      if (sids.length) step.statIds = sids;
      return step;
    })
    .filter((s) => s.text);
  const final = (g.final ?? []).map((f): CalcFinal => {
    const out: CalcFinal = { label: (f.label ?? "").trim() };
    if (typeof f.value === "number" && Number.isFinite(f.value)) out.value = f.value;
    else if (str(f.expr)) out.expr = str(f.expr)!;
    if (typeof f.tolerance === "number" && f.tolerance > 0) out.tolerance = f.tolerance;
    if (str(f.unit)) out.unit = str(f.unit)!;
    if (str(f.set)) out.set = str(f.set)!;
    return out;
  });
  const p: CalcPayload = { question: (g.question ?? "").trim(), steps, final, checks: (g.checks ?? []).map(check).filter((c): c is CalcCheck => !!c) };
  const traps = (g.traps ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 3);
  const hints = (g.hints ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 3);
  if (traps.length) p.traps = traps;
  if (hints.length) p.hints = hints;
  const variable = str(g.variable);
  if (variable && variable !== "x") p.variable = variable;
  return p;
}

export interface RejectedCalc {
  index: number;
  /** `statId:level` of the task's own stat, when known. */
  key: string | null;
  problems: string[];
}

export interface MappedCalc {
  tasks: Task[];
  rejected: RejectedCalc[];
  skipped: { statId: string; level: TaskLevel; reason: string }[];
}

/** Maps and checks a response: a task passes only with valid payload, a passing machine check and every final covered. */
export function mapGeneratedCalc(res: GenerateCalcResponse, ids: ReadonlyMap<string, string>, created?: string, family?: string): MappedCalc {
  const out: MappedCalc = { tasks: [], rejected: [], skipped: [] };
  (res.tasks ?? []).forEach((g, index) => {
    const statIds = [...new Set((g.stats ?? []).map((s) => ids.get(String(s).trim())).filter((x): x is string => !!x))];
    const level = g.level === 1 || g.level === 2 ? (g.level as TaskLevel) : null;
    const problems: string[] = [];
    if (!statIds.length) problems.push(`unknown stats ${JSON.stringify(g.stats)}`);
    if (level === null) problems.push(`level ${g.level}`);
    const payload = generatedCalcPayload(g, ids, statIds);
    problems.push(...validatePayload("calc", payload));
    if (!problems.length) for (const i of uncoveredFinals(payload)) problems.push(`final ${i} (${payload.final[i].label}) is not covered by any check`);
    const k = statIds[0] && level !== null ? key(statIds[0], level) : null;
    if (problems.length) return void out.rejected.push({ index, key: k, problems });
    // Variants of a stat level share a family: Repeatly picks another one after a wrong answer.
    payload.family = family ?? `ai:${statIds[0]}:${level}`;
    const id = aiTaskId("calc", statIds, payload);
    if (out.tasks.some((t) => t.id === id)) return;
    const estSeconds = Math.min(900, Math.max(60, Math.round(g.seconds || 240)));
    const t = { id, type: "calc", statIds, level: level!, estSeconds, payload, source: "ai" } as Task;
    if (created) t.created = created;
    out.tasks.push(t);
  });
  for (const s of res.skipped ?? []) {
    const statId = ids.get(String(s.stat).trim());
    if (statId && (s.level === 1 || s.level === 2)) out.skipped.push({ statId, level: s.level, reason: String(s.reason ?? "").trim() });
  }
  return out;
}

export interface GenerateCalcRun {
  tasks: Task[];
  rejected: RejectedCalc[];
  skipped: MappedCalc["skipped"];
  /** Requested stat levels without a passing task (skipped or failed twice): for generate_tasks. */
  missing: { statId: string; level: TaskLevel }[];
  results: RoutedResult<GenerateCalcResponse>[];
}

/** Generates and checks calc tasks; one retry per failed stat level. Throws AiJobError when the AI call fails. */
export async function runGenerateCalc(router: Router, input: GenerateCalcInput, o: { created?: string; subjectId?: string; family?: string } = {}): Promise<GenerateCalcRun> {
  const run: GenerateCalcRun = { tasks: [], rejected: [], skipped: [], missing: [], results: [] };
  const ask = async (part: GenerateCalcInput): Promise<MappedCalc> => {
    const { prompt, ids } = buildGenerateCalcPrompt(part);
    const r = await router.generateJSON<GenerateCalcResponse>("generate_calc", { system: systemIn(GENERATE_CALC_SYSTEM, contentLang(part.subject, prompt)), prompt, schema: GENERATE_CALC_SCHEMA }, o.subjectId ? { subject: o.subjectId } : {});
    run.results.push(r);
    if (!r.ok) throw new AiJobError("generate_calc", r);
    const m = mapGeneratedCalc(r.value, ids, o.created, o.family);
    for (const t of m.tasks) if (!run.tasks.some((x) => x.id === t.id)) run.tasks.push(t);
    run.rejected.push(...m.rejected);
    run.skipped.push(...m.skipped);
    return m;
  };
  const done = (statId: string, level: TaskLevel) => run.tasks.some((t) => t.level === level && t.statIds[0] === statId);
  const skipped = (statId: string, level: TaskLevel) => run.skipped.some((s) => s.statId === statId && s.level === level);
  for (let i = 0; i < input.stats.length; i += GENERATE_CALC_BATCH) {
    const part = input.stats.slice(i, i + GENERATE_CALC_BATCH);
    const first = await ask({ ...input, stats: part });
    const again = part
      .map((g) => ({ ...g, levels: g.levels.filter((l) => !done(g.stat.id, l) && !skipped(g.stat.id, l)) }))
      .filter((g) => g.levels.length);
    if (again.length) {
      const failed = new Map<string, string[]>();
      for (const r of first.rejected) if (r.key) failed.set(r.key, [...(failed.get(r.key) ?? []), ...r.problems]);
      await ask({ ...input, stats: again, failed });
    }
    for (const g of part) for (const l of g.levels) if (!done(g.stat.id, l)) run.missing.push({ statId: g.stat.id, level: l });
  }
  return run;
}
