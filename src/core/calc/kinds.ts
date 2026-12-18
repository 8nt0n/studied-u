// Which stats are practised by calculating (plan §15.6): method and formula stats of a maths subject. Kept apart from
// generate.ts so session planning can use it without the AI layer.
import type { TaskLevel } from "../model/task";

/** Stat kinds whose levels 1–2 get calc tasks. */
export const CALC_KINDS: ReadonlySet<string> = new Set(["methode", "formel"]);
/** Levels the generator writes calc tasks for; level 0 stays with generate_tasks. */
export const CALC_LEVELS: readonly TaskLevel[] = [1, 2];

/** Subjects whose method and formula stats get calc tasks (Mathe, Mathe LK, …). */
export function isCalcSubject(subjectId: string): boolean {
  return /^mathe(-|$)/.test(subjectId);
}

/** A stat practised with calc tasks: a method or formula stat of a calculation subject. */
export function isCalcStat(s: { subject?: string | null; kind: string }): boolean {
  return !!s.subject && isCalcSubject(s.subject) && CALC_KINDS.has(s.kind);
}
