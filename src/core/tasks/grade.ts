// Deterministic grading (plan §4.1): pure functions from a task + the user's response to a score 0–1 and per-stat
// part scores (fed into core/fsrs rateTask as `partScores`). Responses always use ORIGINAL indexes (the UI maps
// shuffled positions back, see select.ts `presentTask`). `short` needs the AI (ai.ts gradeShort); offline it is
// graded by the user's self-rating like a flashcard.

import type { Rating } from "../model/log";
import type { Task, TaskPayloads, TaskType } from "../model/task";
import { matchText } from "./text";

export type TaskResponse =
  | { type: "flashcard"; button: Rating }
  | { type: "mc"; selected: number[] }
  /** One string per gap, in gap order. */
  | { type: "cloze"; gaps: string[] }
  /** `assign[i]` = index of the pair whose right side was put next to left side i, -1 = left empty. */
  | { type: "match"; assign: number[] }
  /** Original step indexes in the order the user put them. */
  | { type: "order"; order: number[] }
  | { type: "numeric"; text: string }
  /** One string per box (typed or picked from the word bank). */
  | { type: "label"; boxes: string[] }
  /** Offline (no AI): model answer shown, the user rates themselves with the 4 buttons. */
  | { type: "short"; button: Rating }
  /** `items` (kit quizzes, plan §15.5): one per answered item; items with a stat of the task rate it on its own. */
  | { type: "html"; correct: number; total: number; items?: { stat: string; correct: boolean }[] }
  /** Offline (no AI): reference shown, the user rates themselves (capped by hints and wrong result fields). */
  | { type: "calc"; button: Rating }
  | { type: "explain" }
  | { type: "podcast" };

export interface GradeResult {
  /** 0–1. */
  score: number;
  /** Stat id → its own part score (match/label pairs/boxes with a statId); other stats get `score`. */
  parts: Record<string, number>;
  /** Per item (option / gap / pair / box / value): right or wrong. */
  items: boolean[];
  /** Cloze/label: wrong but one typo away. */
  near?: boolean[];
  /** Flashcards and offline short answers: the pressed button (rateTask needs it). */
  button?: Rating;
  /** explain: nothing to grade (no rating is written). */
  ungraded?: boolean;
  /** calc: category of the first mistake the grader found (written to the answer event). */
  mistake?: string;
}

/** Button → score, consistent with the rating thresholds (Again < 0.6 ≤ Hard < 0.9 ≤ Good). */
export const BUTTON_SCORE: Record<Rating, number> = { 1: 0, 2: 0.6, 3: 0.9, 4: 1 };

export class ResponseTypeError extends Error {
  constructor(task: TaskType, response: string) {
    super(`[studied-u] response of type ${response} for a ${task} task`);
  }
}

const mean = (xs: readonly number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (x: number): number => Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000;

function withParts(statIds: readonly string[], score: number, items: boolean[], itemStats?: readonly (string | undefined)[]): GradeResult {
  const parts: Record<string, number> = {};
  for (const id of statIds) {
    const own = itemStats ? items.filter((_, i) => itemStats[i] === id) : [];
    parts[id] = round(own.length ? mean(own.map((x) => (x ? 1 : 0))) : score);
  }
  return { score: round(score), parts, items };
}

export function gradeMc(p: TaskPayloads["mc"], selected: readonly number[]): { score: number; items: boolean[] } {
  const correct = new Set(p.correct);
  const sel = new Set(selected);
  const items = p.options.map((_, i) => correct.has(i) === sel.has(i));
  if (correct.size <= 1) return { score: [...sel].length === 1 && correct.has(selected[0]!) ? 1 : 0, items };
  // "Select all that apply": hits minus wrong picks, over the number of correct options.
  let hits = 0;
  let wrong = 0;
  for (const i of sel) (correct.has(i) ? hits++ : wrong++);
  return { score: Math.max(0, (hits - wrong) / correct.size), items };
}

export function gradeCloze(p: TaskPayloads["cloze"], given: readonly string[]): { score: number; items: boolean[]; near: boolean[] } {
  const m = p.gaps.map((g, i) => matchText(given[i] ?? "", [g.answer, ...(g.variants ?? [])], { caseSensitive: p.caseSensitive }));
  const items = m.map((x) => x.correct);
  return { score: mean(items.map((x) => (x ? 1 : 0))), items, near: m.map((x) => x.near) };
}

export function gradeMatch(p: TaskPayloads["match"], assign: readonly number[]): { score: number; items: boolean[] } {
  // Pairs with the same right text are interchangeable.
  const items = p.pairs.map((pair, i) => {
    const a = assign[i];
    return a !== undefined && a >= 0 && a < p.pairs.length && p.pairs[a]!.right.trim() === pair.right.trim();
  });
  return { score: mean(items.map((x) => (x ? 1 : 0))), items };
}

/** Length of the longest strictly increasing subsequence. */
function lis(xs: readonly number[]): number {
  const tails: number[] = [];
  for (const x of xs) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid]! < x) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = x;
  }
  return tails.length;
}

/**
 * Partial credit = longest run of steps already in the right relative order (LIS) over the number of steps:
 * one step moved to the wrong place costs 1/n, a fully reversed list scores 1/n. Items = step at its right position.
 */
export function gradeOrder(p: TaskPayloads["order"], order: readonly number[]): { score: number; items: boolean[] } {
  const n = p.steps.length;
  const seen = new Set<number>();
  const valid = order.filter((i) => Number.isInteger(i) && i >= 0 && i < n && !seen.has(i) && (seen.add(i), true));
  const items = p.steps.map((_, pos) => valid[pos] === pos);
  return { score: n ? lis(valid) / n : 0, items };
}

// ---------------------------------------------------------------------------------------------------------------
// Numeric

const NUM = String.raw`[-+−]?\d+(?:[.,]\d+)?(?:[eE][-+]?\d+)?(?:\s*/\s*\d+(?:[.,]\d+)?)?`;

const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const fromSup = (s: string) => [...s].map((c) => (c === "⁻" ? "-" : String(SUP.indexOf(c)))).join("");
/** "1,5 · 10^3", "1.5×10⁻³", "2*10^(−4)" → "1.5e3" … (one number, read by NUM's exponent part). */
const POW10 = new RegExp(String.raw`(\d+(?:[.,]\d+)?)\s*[·⋅×*]\s*10\s*(?:\^\s*\(?\s*([-+−]?\d+)\s*\)?|([⁻]?[${SUP}]+))`, "g");
/** A unit's power right after its letters ("cm²", "m/s^2", "m³"): dropped, it is not part of the answer. */
const UNIT_POWER = new RegExp(String.raw`([A-Za-zµμ°Ω])(?:[⁻${SUP}]+|\^\s*-?\d+)`, "g");

function toNumber(tok: string): number {
  const t = tok.replace(/−/g, "-").replace(/\s+/g, "");
  const [a, b] = t.split("/");
  const v = Number(a!.replace(",", "."));
  return b !== undefined ? v / Number(b.replace(",", ".")) : v;
}

/**
 * Reads all numbers of a typed answer: "x=2; x=-3", "x₁ = 2, x₂ = −3", "2 und -3", "±2" (= 2 and −2), "2,5" (German
 * decimal comma = 2.5; "2, 5" with a space = two numbers), "1/3", "L = {2; -3}", "1,5 · 10^3" / "1,5e3" (one number), "12 cm²" (the unit's power is no number). Variable names (also with digits,
 * like x1) are dropped first.
 */
export function parseNumbers(text: string): number[] {
  let t = text
    .replace(POW10, (_, m: string, e?: string, sup?: string) => `${m.replace(",", ".")}e${(e ?? fromSup(sup!)).replace("−", "-")}`)
    .replace(UNIT_POWER, "$1");
  t = t.normalize("NFKC").replace(/[−–]/g, "-");
  // "x1 =", "x_2=", "f(x) =" … → separator.
  t = t.replace(/[A-Za-zÄÖÜäöü_][\w()]*\s*[=≈]/g, ";");
  const out: number[] = [];
  const re = new RegExp(String.raw`(±|\+-|\+/-)?\s*(${NUM})`, "g");
  for (const m of t.matchAll(re)) {
    const v = toNumber(m[2]!);
    if (!Number.isFinite(v)) continue;
    if (m[1]) out.push(Math.abs(v), -Math.abs(v));
    else out.push(v);
  }
  return out;
}

export function gradeNumeric(p: TaskPayloads["numeric"], text: string): { score: number; items: boolean[] } {
  const given = parseNumbers(text);
  const tol = Math.max(0, p.tolerance ?? 0) + 1e-9;
  const ok = (a: number, b: number) => Math.abs(a - b) <= tol;
  if (!p.set) {
    const items = p.answers.map((a, i) => given[i] !== undefined && ok(given[i]!, a));
    const extra = Math.max(0, given.length - p.answers.length);
    return { score: Math.max(0, items.filter(Boolean).length - extra) / p.answers.length, items };
  }
  // Set: order doesn't matter; each given value can match one expected value; extra wrong values cost points.
  const used = new Set<number>();
  const items = p.answers.map((a) => {
    const j = given.findIndex((g, k) => !used.has(k) && ok(g, a));
    if (j < 0) return false;
    used.add(j);
    return true;
  });
  const hits = items.filter(Boolean).length;
  return { score: hits / Math.max(p.answers.length, given.length), items };
}

export function gradeLabel(p: TaskPayloads["label"], given: readonly string[]): { score: number; items: boolean[]; near: boolean[] } {
  const m = p.boxes.map((b, i) => matchText(given[i] ?? "", [b.answer, ...(b.variants ?? [])]));
  const items = m.map((x) => x.correct);
  return { score: mean(items.map((x) => (x ? 1 : 0))), items, near: m.map((x) => x.near) };
}

/** Grades a response. Throws ResponseTypeError when the response doesn't fit the task type. */
export function gradeTask(task: Task, r: TaskResponse): GradeResult {
  if (r.type !== task.type) throw new ResponseTypeError(task.type, r.type);
  const ids = task.statIds;
  switch (task.type) {
    case "flashcard":
    case "short":
    case "calc": {
      const button = (r as { button: Rating }).button;
      return { ...withParts(ids, BUTTON_SCORE[button] ?? 0, [button >= 3]), button };
    }
    case "mc": {
      const g = gradeMc(task.payload, (r as { selected: number[] }).selected);
      return withParts(ids, g.score, g.items);
    }
    case "cloze": {
      const g = gradeCloze(task.payload, (r as { gaps: string[] }).gaps);
      return { ...withParts(ids, g.score, g.items), near: g.near };
    }
    case "match": {
      const g = gradeMatch(task.payload, (r as { assign: number[] }).assign);
      return withParts(ids, g.score, g.items, task.payload.pairs.map((p) => p.statId));
    }
    case "order": {
      const g = gradeOrder(task.payload, (r as { order: number[] }).order);
      return withParts(ids, g.score, g.items);
    }
    case "numeric": {
      const g = gradeNumeric(task.payload, (r as { text: string }).text);
      return withParts(ids, g.score, g.items);
    }
    case "label": {
      const g = gradeLabel(task.payload, (r as { boxes: string[] }).boxes);
      return { ...withParts(ids, g.score, g.items, task.payload.boxes.map((b) => b.statId)), near: g.near };
    }
    case "html": {
      const { correct, total, items } = r as Extract<TaskResponse, { type: "html" }>;
      const score = total > 0 ? Math.min(1, Math.max(0, correct) / total) : 0;
      if (!items?.length) return withParts(ids, score, []);
      return withParts(
        ids,
        score,
        items.map((i) => i.correct),
        items.map((i) => i.stat),
      );
    }
    case "explain":
    case "podcast":
      return { score: 1, parts: {}, items: [], ungraded: true };
  }
}
