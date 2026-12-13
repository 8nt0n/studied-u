/**
 * Task result → FSRS rating (plan §5.2). Pure; the runner calls `rateTask` when a task is answered and writes the
 * result into `answer.ratings`, the replay (model.ts) only reads ratings back.
 *
 * | Outcome                                              | Rating |
 * | skipped, timed out, or score < 60 %                  | Again  |
 * | 60–89 %, or ≥ 90 % but only with the +30 s           | Hard   |
 * | ≥ 90 % within the time                               | Good   |
 * | ≥ 90 % in under half the time on a level-2 task      | Easy   |
 * | flashcard, self-rated (offline) short answer or calc | the button                                             |
 */

import type { Rating } from "../model/log";
import type { TaskLevel, TaskType } from "../model/task";

export const AGAIN: Rating = 1;
export const HARD: Rating = 2;
export const GOOD: Rating = 3;
export const EASY: Rating = 4;

/** Score thresholds (0–1). */
export const PASS_SCORE = 0.6;
export const GOOD_SCORE = 0.9;
/** The "+30 s" button (plan §6.6). */
export const EXTEND_MS = 30_000;

export interface TaskOutcome {
  skipped?: boolean;
  timedOut?: boolean;
  /** 0–1. */
  score: number;
  /** Time spent. */
  ms: number;
  /** Time limit without the extension (task estSeconds × 1000). Absent = no time rules (no Easy either). */
  limitMs?: number;
  /** The +30 s was used. */
  extended?: boolean;
  /** Task level; Easy only on level 2. */
  level?: TaskLevel;
}

/** Rating for one score under the time rules of the outcome. */
export function rateOutcome(o: TaskOutcome): Rating {
  if (o.skipped || o.timedOut) return AGAIN;
  const score = Number.isFinite(o.score) ? o.score : 0;
  if (score < PASS_SCORE) return AGAIN;
  const limit = o.limitMs;
  // Over the limit (plus the extension if used) without a timeout event still counts as a timeout.
  if (limit !== undefined && o.ms > limit + (o.extended ? EXTEND_MS : 0)) return AGAIN;
  if (score < GOOD_SCORE) return HARD;
  if (o.extended || (limit !== undefined && o.ms > limit)) return HARD;
  if (o.level === 2 && limit !== undefined && o.ms < limit / 2) return EASY;
  return GOOD;
}

export interface RateTaskInput {
  type: TaskType;
  statIds: readonly string[];
  outcome: TaskOutcome;
  /** Flashcards and self-rated (offline) short answers and calculations: the button the user pressed. */
  button?: Rating;
  /**
   * Tasks with parts (match, label …): stat id → score of that stat's own parts (0–1). Stats without an entry get
   * the overall score.
   */
  partScores?: Readonly<Record<string, number>>;
}

/** Stat id → rating for one answered (or skipped / timed-out) task. */
export function rateTask(t: RateTaskInput): Record<string, Rating> {
  const out: Record<string, Rating> = {};
  const failed = t.outcome.skipped || t.outcome.timedOut;
  for (const id of t.statIds) {
    if (!failed && (t.type === "flashcard" || t.type === "short" || t.type === "calc") && t.button) out[id] = t.button;
    else {
      const part = t.partScores?.[id];
      out[id] = rateOutcome(part === undefined ? t.outcome : { ...t.outcome, score: part });
    }
  }
  return out;
}

/** Exam analysis result per stat (0–1) → rating: no time rules, so at most Good. */
export function rateExamScore(score: number): Rating {
  if (!(score >= PASS_SCORE)) return AGAIN;
  return score < GOOD_SCORE ? HARD : GOOD;
}
