// Grading of a `calc` task (plan §15.6): result fields by machine (finals.ts), the working by the AI (router job
// grade_calc), the SCORE computed here from the step points and three caps:
// - a wrong final result: at most 60 % (the result fields beat the AI's finalCorrect when they were filled),
// - no working: a right result alone is worth 50 %,
// - hints: every opened hint lowers the best possible score by 25 points.
// Steps with statIds give those stats their own part score. Offline: the reference shows and the student rates
// themselves, with the buttons capped the same way.

import type { AIRouter, RoutedResult } from "../ai/router";
import type { Rating } from "../model/log";
import type { CalcPayload } from "../model/task";
import { GRADE_CALC_SCHEMA, GRADE_CALC_SYSTEM, MISTAKE_CATEGORIES, buildGradeCalcPrompt, type GradeCalcResponse, type MistakeCategory } from "../prompts/grade-calc";
import { checkFinals, finalsSummary, type FinalVerdict } from "./finals";
import { answerLang, systemIn } from "../i18n/ai";

export type StepVerdict = "ok" | "other" | "wrong" | "missing";
export type CalcCap = "final" | "noWorking" | "hints";

export interface CalcInput {
  working: string;
  /** One string per result field, in `final` order. */
  finals: string[];
  /** Hints opened. */
  hints: number;
}

export interface CalcFirstError {
  excerpt: string;
  category: MistakeCategory;
  explanation: string;
}

export type CalcGrade =
  | {
      ok: true;
      score: number;
      /** Stat id → part score. */
      parts: Record<string, number>;
      steps: { verdict: StepVerdict; note?: string }[];
      finals: FinalVerdict[];
      firstError: CalcFirstError | null;
      feedback: string;
      /** Caps that lowered the score. */
      caps: CalcCap[];
      result?: RoutedResult<GradeCalcResponse>;
    }
  /** No AI: the reference shows, the student rates themselves up to `maxButton`. */
  | { ok: false; selfRating: true; finals: FinalVerdict[]; maxButton: Rating; reason: string };

export const FINAL_WRONG_CAP = 0.6;
export const NO_WORKING_SCORE = 0.5;
export const HINT_COST = 0.25;

export const hintCap = (hints: number): number => Math.max(0, 1 - HINT_COST * Math.max(0, hints));

type Router = Pick<AIRouter, "generateJSON">;

const round = (x: number): number => Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000;

/** Highest self-rating button for a score cap (Again < 0.6 ≤ Hard < 0.9 ≤ Good). */
export function capButton(cap: number): Rating {
  if (cap >= 1) return 4;
  if (cap >= 0.9) return 3;
  if (cap >= 0.6) return 2;
  return 1;
}

/** Are all result fields filled and right? */
const allRight = (finals: readonly FinalVerdict[]) => finals.length > 0 && finals.every((f) => f.state === "ok");

/** Was the final result wrong? Filled result fields decide; with none filled the AI's finalCorrect does. */
export function finalWrong(finals: readonly FinalVerdict[], aiFinalCorrect: boolean): boolean {
  const s = finalsSummary(finals);
  if (s.filled === 0) return !aiFinalCorrect;
  return s.wrong > 0 || (s.empty > 0 && !aiFinalCorrect);
}

/** Score + part scores from the step verdicts (deterministic). */
export function scoreCalc(
  p: CalcPayload,
  statIds: readonly string[],
  steps: readonly StepVerdict[],
  finals: readonly FinalVerdict[],
  o: { hints: number; aiFinalCorrect: boolean },
): { score: number; parts: Record<string, number>; caps: CalcCap[] } {
  const weight = (i: number) => Math.max(0, p.steps[i]?.points ?? 1);
  const good = (i: number) => (steps[i] === "ok" || steps[i] === "other" ? 1 : 0);
  const share = (idx: number[]): number => {
    const w = idx.reduce((s, i) => s + weight(i), 0);
    return w > 0 ? idx.reduce((s, i) => s + weight(i) * good(i), 0) / w : idx.length ? idx.reduce((s, i) => s + good(i), 0) / idx.length : 0;
  };
  const caps: CalcCap[] = [];
  let score = share(p.steps.map((_, i) => i));
  // A right result counts at least as much as a right result without working.
  if (allRight(finals)) score = Math.max(score, NO_WORKING_SCORE);
  if (finalWrong(finals, o.aiFinalCorrect) && score > FINAL_WRONG_CAP) {
    score = FINAL_WRONG_CAP;
    caps.push("final");
  }
  const hc = hintCap(o.hints);
  if (o.hints > 0 && score > hc) {
    score = hc;
    caps.push("hints");
  }
  const parts: Record<string, number> = {};
  for (const id of statIds) {
    const own = p.steps.map((s, i) => (s.statIds?.includes(id) ? i : -1)).filter((i) => i >= 0);
    parts[id] = round(own.length ? Math.min(share(own), hc) : score);
  }
  return { score: round(score), parts, caps };
}

/** AI output → one verdict per reference step (skipped or unknown ids count as missing). */
export function mapCalcSteps(p: CalcPayload, r: GradeCalcResponse): { verdict: StepVerdict; note?: string }[] {
  return p.steps.map((_, i) => {
    const s = r.steps.find((x) => x.id.trim().replace(/^\[|\]$/g, "") === `s${i + 1}`);
    const verdict: StepVerdict = s && ["ok", "other", "wrong", "missing"].includes(s.verdict) ? s.verdict : "missing";
    const note = s?.note?.trim();
    return note ? { verdict, note } : { verdict };
  });
}

/** The first mistake, if its category is known (an unknown one becomes "sonstiges"). */
export function mapFirstError(r: GradeCalcResponse): CalcFirstError | null {
  const e = r.firstError;
  if (!e || !e.explanation?.trim()) return null;
  const category = (MISTAKE_CATEGORIES as readonly string[]).includes(e.category) ? e.category : "sonstiges";
  return { excerpt: (e.excerpt ?? "").trim(), category, explanation: e.explanation.trim() };
}

/** Where the excerpt sits in the working (exact, else with whitespace ignored), for the highlight. */
export function findExcerpt(working: string, excerpt: string): { start: number; end: number } | null {
  const ex = excerpt.trim();
  if (!ex) return null;
  const i = working.indexOf(ex);
  if (i >= 0) return { start: i, end: i + ex.length };
  // Whitespace-insensitive: map positions of the non-space characters.
  const pos: number[] = [];
  let squeezed = "";
  for (let k = 0; k < working.length; k++) {
    if (/\s/.test(working[k])) continue;
    pos.push(k);
    squeezed += working[k];
  }
  const target = ex.replace(/\s+/g, "");
  const j = squeezed.indexOf(target);
  if (j < 0 || !target) return null;
  return { start: pos[j], end: pos[j + target.length - 1] + 1 };
}

/** Grades a calculation; never throws for AI trouble (falls back to self-rating). */
export async function gradeCalc(router: Router, p: CalcPayload, statIds: readonly string[], input: CalcInput, subjectId?: string, known: readonly string[] = []): Promise<CalcGrade> {
  const finals = checkFinals(p.final, input.finals, p.variable);
  const wrongCap = finalsSummary(finals).wrong > 0 ? FINAL_WRONG_CAP : 1;
  const fallback = (reason: string): CalcGrade => ({ ok: false, selfRating: true, finals, maxButton: capButton(Math.min(hintCap(input.hints), wrongCap)), reason });
  if (!input.working.trim()) {
    // No working, no AI: a right result alone is worth half.
    const score = round(Math.min(allRight(finals) ? NO_WORKING_SCORE : 0, hintCap(input.hints)));
    return {
      ok: true,
      score,
      parts: Object.fromEntries(statIds.map((id) => [id, score])),
      steps: p.steps.map(() => ({ verdict: "missing" })),
      finals,
      firstError: null,
      feedback: allRight(finals) ? "Das Ergebnis stimmt, aber ohne Rechenweg gibt es nur die Hälfte der Punkte." : "Ohne Rechenweg und ohne richtiges Ergebnis gibt es keine Punkte.",
      caps: ["noWorking"],
    };
  }
  const fields = p.final.map((f, i) => ({ label: f.label, typed: input.finals[i] ?? "", state: finals[i].state }));
  let r: RoutedResult<GradeCalcResponse>;
  try {
    r = await router.generateJSON<GradeCalcResponse>(
      "grade_calc",
      { system: systemIn(GRADE_CALC_SYSTEM, answerLang(subjectId)), prompt: buildGradeCalcPrompt(p, input.working, fields, known), schema: GRADE_CALC_SCHEMA },
      subjectId ? { subject: subjectId } : {},
    );
  } catch (e) {
    return fallback(String(e));
  }
  if (!r.ok) return fallback(`${r.reason}: ${r.detail}`);
  const steps = mapCalcSteps(p, r.value);
  const s = scoreCalc(p, statIds, steps.map((x) => x.verdict), finals, { hints: input.hints, aiFinalCorrect: r.value.finalCorrect === true });
  return { ok: true, ...s, steps, finals, firstError: mapFirstError(r.value), feedback: r.value.feedback.trim(), result: r };
}
