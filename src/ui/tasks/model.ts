// Pure helpers of the task renderers (plan §4.1): text splitting (math, cloze gaps), drag/pair math, the HTML
// task's message, grading glue and the feedback shown after an answer. Unit-tested in model.test.ts.
import type { Task, TaskPayloads, TaskType } from "../../core/model/task";
import { hash32, seededRandom } from "../../core/session/random";
import type { SubmitInput } from "../../core/session/runner";
import { gradeTask, permutation, presentTask, type GradeResult, type PresentedTask, type TaskResponse } from "../../core/tasks";
import { tr } from "../../core/i18n";

/** What a renderer hands back: a response for gradeTask, or an already graded result (AI-graded short answer). */
export type TaskAnswer = { response: TaskResponse } | { graded: GradeResult };

/** Shuffles a task the same way every time it is shown in this session (resume shows the same order). */
export function presentFor(task: Task, seed: string): PresentedTask {
  return presentTask(task, seededRandom(hash32(`${seed}|${task.id}`)));
}

export function gradeAnswer(task: Task, answer: TaskAnswer): GradeResult {
  return "graded" in answer ? answer.graded : gradeTask(task, answer.response);
}

/** Runner input for a graded answer. `explain` is not graded: no ratings are written. */
export function submitInput(result: GradeResult): SubmitInput {
  if (result.ungraded) return { score: 1, ratings: {} };
  return { score: result.score, button: result.button, partScores: result.parts, ...(result.mistake ? { mistake: result.mistake } : {}) };
}

// ---- text -------------------------------------------------------------------------------------------------------

export type MathSegment = { kind: "text"; text: string } | { kind: "math"; tex: string; display: boolean };

/** "a $x^2$ b $$y$$" → text / inline math / display math. `\$` stays a dollar sign; an unclosed `$` is text. */
export function splitMath(text: string): MathSegment[] {
  const out: MathSegment[] = [];
  // No lookbehinds (iOS before 16.4 can't parse them): the last character class keeps a closing $ from following a
  // backslash, and the loop skips an opening $ that follows one.
  const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]*?[^$\n\\])\$/g;
  let last = 0;
  const pushText = (s: string) => {
    if (!s) return;
    const t = s.replace(/\\\$/g, "$");
    const prev = out[out.length - 1];
    if (prev?.kind === "text") prev.text += t;
    else out.push({ kind: "text", text: t });
  };
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[2] !== undefined && text.charAt(m.index - 1) === "\\") {
      re.lastIndex = m.index + 1; // \$ is a dollar sign, not the start of a formula
      continue;
    }
    pushText(text.slice(last, m.index));
    out.push(m[1] !== undefined ? { kind: "math", tex: m[1].trim(), display: true } : { kind: "math", tex: m[2].trim(), display: false });
    last = m.index + m[0].length;
  }
  pushText(text.slice(last));
  return out;
}

export type ClozePart = { kind: "text"; text: string } | { kind: "gap"; gap: number };

/** "A {{0}} is {{1}}." → text, gap 0, text, gap 1, text. */
export function splitCloze(text: string): ClozePart[] {
  const out: ClozePart[] = [];
  let last = 0;
  for (const m of text.matchAll(/\{\{(\d+)\}\}/g)) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    out.push({ kind: "gap", gap: Number(m[1]) });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

// ---- order (drag) -----------------------------------------------------------------------------------------------

/** The list with the element at `from` moved to `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
}

/** Row a dragged row lands on after moving `dy` canvas px (rows `pitch` px apart). */
export function dropIndex(from: number, dy: number, pitch: number, n: number): number {
  return Math.max(0, Math.min(n - 1, from + Math.round(dy / pitch)));
}

/** Where a row sits while another one is dragged from `from` towards `to` (in rows, 0 = stays). */
export function shiftWhileDragging(index: number, from: number, to: number): number {
  if (index === from) return 0;
  if (from < to && index > from && index <= to) return -1;
  if (to < from && index >= to && index < from) return 1;
  return 0;
}

// ---- match ------------------------------------------------------------------------------------------------------

/**
 * Puts right side `right` (display index) next to left side `left`. A right side sits next to one left side at most;
 * tapping the pair that is already there takes it off again. `assign[i]` = display index or -1.
 */
export function assignPair(assign: readonly number[], left: number, right: number): number[] {
  const out = assign.map((r) => (r === right ? -1 : r));
  out[left] = assign[left] === right ? -1 : right;
  return out;
}

// ---- label ------------------------------------------------------------------------------------------------------

/** The order in which the boxes are asked for ("Find and click: …"), seeded like presentFor. */
export function labelOrder(task: Task, seed: string): number[] {
  const n = task.type === "label" ? task.payload.boxes.length : 0;
  return permutation(n, seededRandom(hash32(`${seed}|${task.id}|label`)));
}

// ---- html -------------------------------------------------------------------------------------------------------

export interface HtmlItem {
  /** Stat id the item rates ("" = none: it only counts for the score). */
  stat: string;
  correct: boolean;
}

export interface HtmlResult {
  correct: number;
  total: number;
  /** The quiz says it is finished (old quizzes without items: also when everything is correct). */
  done: boolean;
  /** Kit quizzes (core/html/kit.ts): one entry per answered item; grading turns them into per-stat parts. */
  items?: HtmlItem[];
}

/** More than any quiz asks; protects the log from a runaway quiz. */
const MAX_HTML_ITEMS = 500;

/**
 * A sandboxed quiz's postMessage `{type: "studiedu:result", correct, total, done?, items?}`; anything else → null.
 * With `items` (the kit), correct/total come from the items and only an explicit `done` finishes the quiz.
 */
export function parseHtmlResult(data: unknown): HtmlResult | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.type !== "studiedu:result") return null;
  if (Array.isArray(d.items)) {
    const items: HtmlItem[] = [];
    for (const x of d.items.slice(0, MAX_HTML_ITEMS)) {
      if (!x || typeof x !== "object" || typeof (x as HtmlItem).correct !== "boolean") continue;
      const stat = (x as HtmlItem).stat;
      items.push({ stat: typeof stat === "string" ? stat.slice(0, 64) : "", correct: (x as HtmlItem).correct });
    }
    if (items.length) {
      const declared = Number(d.total);
      const total = Math.max(items.length, Number.isFinite(declared) ? Math.min(Math.floor(declared), MAX_HTML_ITEMS) : 0);
      return { correct: items.filter((i) => i.correct).length, total, done: d.done === true, items };
    }
  }
  const correct = Number(d.correct);
  const total = Number(d.total);
  if (!Number.isFinite(correct) || !Number.isFinite(total) || total <= 0 || correct < 0) return null;
  const c = Math.min(correct, total);
  return { correct: c, total, done: d.done === true || c >= total };
}

// ---- feedback ---------------------------------------------------------------------------------------------------

export type Verdict = "correct" | "partial" | "wrong" | "none";

/** Self-rated and ungraded tasks get no verdict banner. */
export function verdict(type: TaskType, result: GradeResult): Verdict {
  if (result.ungraded || type === "flashcard" || result.button !== undefined) return "none";
  if (result.score >= 0.999) return "correct";
  return result.score > 0 ? "partial" : "wrong";
}

/**
 * How long the feedback stays before the next task. null = until "Next": every graded answer waits, so there is time
 * to read the explanation and to flag a wrong task (beta.7; before, mc/cloze/… moved on after 1.4 s or 4.5 s).
 * 0 = no feedback (self-rating, flashcards).
 */
export function feedbackHoldMs(_type: TaskType, v: Verdict): number | null {
  return v === "none" ? 0 : null;
}

export function verdictText(v: Verdict, result: GradeResult): string {
  if (v === "correct") return tr("Correct");
  if (v === "partial") return tr("Partly right · {0} %", { "0": Math.round(result.score * 100) });
  if (v === "wrong") return tr("Not quite");
  return "";
}

/** 2.5 → "2,5", -3 → "−3" (German decimal comma, real minus sign). */
export function formatNumber(n: number): string {
  const s = String(Math.round(n * 1e6) / 1e6).replace(".", ",");
  return s.startsWith("-") ? `−${s.slice(1)}` : s;
}

/** Expected values of a numeric task as shown after answering: "3; −2 (±0,1) m". */
export function numericAnswerText(p: TaskPayloads["numeric"]): string {
  const values = p.answers.map(formatNumber).join("; ");
  const tol = p.tolerance ? ` (±${formatNumber(p.tolerance)})` : "";
  return `${values}${tol}${p.unit ? ` ${p.unit}` : ""}`;
}

// ---- formulas without MathJax (preview) -------------------------------------------------------------------------

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻", "+": "⁺", n: "ⁿ" };
const SYMBOLS: Record<string, string> = {
  cdot: "·", times: "×", pm: "±", mp: "∓", infty: "∞", le: "≤", leq: "≤", ge: "≥", geq: "≥", neq: "≠", ne: "≠",
  to: "→", rightarrow: "→", Rightarrow: "⇒", Leftrightarrow: "⇔", approx: "≈", in: "∈", mathbb: "", left: "", right: "",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", pi: "π", lambda: "λ", mu: "μ", sigma: "σ", varphi: "φ", phi: "φ",
};
const wrap = (s: string) => (/^[\w.,]+$/.test(s) ? s : `(${s})`);

/** Readable plain text for simple TeX when renderMath is missing: \frac{a}{b} → (a)/(b), x^2 → x², \pm → ±. */
export function texToText(tex: string): string {
  let s = tex;
  for (let i = 0; i < 10; i++) {
    const next = s
      .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a: string, b: string) => `${wrap(a.trim())}/${wrap(b.trim())}`)
      .replace(/\\sqrt\{([^{}]*)\}/g, (_, a: string) => `√${wrap(a.trim())}`)
      .replace(/\\(?:text|mathrm|operatorname|mathbb)\{([^{}]*)\}/g, "$1");
    if (next === s) break;
    s = next;
  }
  s = s
    .replace(/\^\{([^{}]*)\}|\^(\w)/g, (_, a: string | undefined, b: string | undefined) => {
      const t = a ?? b ?? "";
      return [...t].every((c) => SUP[c]) ? [...t].map((c) => SUP[c]).join("") : t.length === 1 ? `^${t}` : `^(${t})`;
    })
    .replace(/_\{([^{}]*)\}|_(\w)/g, (_, a: string | undefined, b: string | undefined) => a ?? b ?? "")
    .replace(/\\([A-Za-z]+)/g, (_, name: string) => SYMBOLS[name] ?? name)
    .replace(/\\[,;! ]/g, " ")
    .replace(/[{}]/g, "")
    .replace(/\s*-\s*/g, (m) => (m.includes(" ") ? " − " : "−"))
    .replace(/\s+/g, " ");
  return s.trim();
}
