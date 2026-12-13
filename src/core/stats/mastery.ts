/**
 * Mastery numbers (plan §5.3). The real source is `fsrsMastery` in core/fsrs/model.ts (log replay + SR seeds);
 * `seedMastery` below is the old SR-seed-only source (FSRS-4.5 curve), kept for tests and the fallback.
 */

import type { Card as FsrsCard } from "ts-fsrs";
import type { AtomicStat } from "../model/stat";

export interface StatMastery {
  /** 0..1 = R(now) × min(1, ln(1+S) / ln(1+120)). */
  mastery: number;
  /** A review is due (due date reached). Never-practiced stats are not due, they are new. */
  due: boolean;
}

export interface MasterySource {
  /** null = never practiced (mastery 0, not due). */
  get(statId: string): StatMastery | null;
}

export const NO_MASTERY: MasterySource = { get: () => null };

/** Card fields the formula needs (a ts-fsrs Card fits). */
export type MemoryState = Pick<FsrsCard, "stability" | "due"> & { last_review?: Date | null };

// FSRS-4.5 forgetting curve; good enough until Phase 2 brings the fitted parameters.
const DECAY = -0.5;
const FACTOR = 19 / 81;
const DAY_MS = 86_400_000;
/** Stability (days) that counts as "deeply anchored" (plan §5.3). */
export const DEEP_STABILITY_DAYS = 120;

export function retrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / stability, DECAY);
}

export function masteryOf(state: MemoryState, now: Date): StatMastery {
  const last = state.last_review ?? state.due;
  const elapsed = (now.getTime() - last.getTime()) / DAY_MS;
  const r = retrievability(elapsed, state.stability);
  const depth = Math.min(1, Math.log(1 + state.stability) / Math.log(1 + DEEP_STABILITY_DAYS));
  return { mastery: Math.max(0, Math.min(1, r * depth)), due: state.due.getTime() <= now.getTime() };
}

/**
 * Mastery from imported SR seeds: `seeds` = card key → seed (cardSeed), `cardLinks` = card key → stat ids.
 * A stat tested by several cards takes the weakest one (lowest stability), like a card's siblings.
 */
export function seedMastery(cardLinks: Readonly<Record<string, readonly string[]>>, seeds: ReadonlyMap<string, MemoryState | null>, now: Date): MasterySource {
  const byStat = new Map<string, MemoryState>();
  for (const [card, statIds] of Object.entries(cardLinks)) {
    const seed = seeds.get(card);
    if (!seed) continue;
    for (const id of statIds) {
      const prev = byStat.get(id);
      if (!prev || seed.stability < prev.stability) byStat.set(id, seed);
    }
  }
  const cache = new Map<string, StatMastery>();
  return {
    get(id) {
      const s = byStat.get(id);
      if (!s) return null;
      let m = cache.get(id);
      if (!m) cache.set(id, (m = masteryOf(s, now)));
      return m;
    },
  };
}

/** Group mastery (topic, Lernbereich, subject): average of its stats, core stats counted double. */
export function groupMastery(items: readonly { mastery: number; tier: AtomicStat["tier"] }[]): number {
  let sum = 0;
  let weight = 0;
  for (const it of items) {
    const w = it.tier === "core" ? 2 : 1;
    sum += it.mastery * w;
    weight += w;
  }
  return weight ? sum / weight : 0;
}
