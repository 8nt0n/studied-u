/**
 * Memory model (plan §5.1, §5.3): the merged logs of all devices replayed in time order through ts-fsrs, one FSRS
 * card per atomic stat, seeded from the imported Spaced Repetition schedules. Pure; no Obsidian, no storage.
 *
 * - `replayLog(events, {seeds, from})` → `ReplaySnapshot`. Pass the previous snapshot as `from`: when the log only
 *   grew at the end (same events up to `from.count`, same seeds) only the new events are replayed, otherwise
 *   everything is recomputed (a device synced older events, the seeds changed …).
 * - `fsrsMastery(snapshot, {now, tierOf, retention})` = the Stats page's `MasterySource`.
 * - `examReadiness(snapshot, statIds, examDay)` = mean R on the exam day.
 */

import { createEmptyCard, forgetting_curve, fsrs, State, type Card, type FSRS, type FSRSParameters, type Grade } from "ts-fsrs";
import type { DeviceLogEvent, LogEvent, Rating } from "../model/log";
import type { StatTier } from "../model/stat";
import { DEEP_STABILITY_DAYS, type MasterySource, type StatMastery } from "../stats/mastery";
import { AGAIN, rateExamScore } from "./rating";

const DAY_MS = 86_400_000;

export interface StatMemory {
  card: Card;
  /** Logged reviews (seeds don't count). */
  reviews: number;
  lastRating: Rating | null;
  /** Started from an SR seed. */
  seeded: boolean;
}

export interface ReplaySnapshot {
  /** Stat id → memory. Stats only seeded (no logged review yet) are included. */
  states: Map<string, StatMemory>;
  /** Number of merged-log events consumed (all event types). */
  count: number;
  /** Rolling hash over the identity of those events (resume check). */
  hash: number;
  /** Fingerprint of the seeds the replay started from. */
  seedKey: string;
  /** true = this call resumed from `from` instead of replaying everything. */
  resumed: boolean;
}

/** Default scheduler: ts-fsrs defaults (FSRS-6 weights), no fuzz so replays are deterministic. */
export function createScheduler(params: Partial<FSRSParameters> = {}): FSRS {
  return fsrs({ enable_fuzz: false, ...params });
}

const DEFAULT_SCHEDULER = createScheduler();

/**
 * Stat id → seed from the SR history: `cardLinks` = card key → stat ids, `cardSeeds` = card key → `cardSeed(card)`.
 * A stat tested by several cards takes the weakest one (lowest stability), like a card's siblings.
 */
export function statSeeds(cardLinks: Readonly<Record<string, readonly string[]>>, cardSeeds: ReadonlyMap<string, Card | null>): Map<string, Card> {
  const out = new Map<string, Card>();
  for (const [key, ids] of Object.entries(cardLinks)) {
    const seed = cardSeeds.get(key);
    if (!seed) continue;
    for (const id of ids) {
      const prev = out.get(id);
      if (!prev || seed.stability < prev.stability) out.set(id, seed);
    }
  }
  return out;
}

function seedFingerprint(seeds: ReadonlyMap<string, Card>): string {
  const parts: string[] = [];
  for (const [id, c] of seeds) parts.push(`${id}:${c.stability}:${c.difficulty}:${c.last_review?.getTime() ?? ""}:${c.state}`);
  parts.sort();
  return `${parts.length}/${hashString(parts.join("|"), 0x811c9dc5)}`;
}

function hashString(s: string, h: number): number {
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function eventKey(e: LogEvent & { device?: string }): string {
  const extra = e.ev === "answer" || e.ev === "skip" || e.ev === "timeout" ? e.task : e.ev === "exam_result" ? e.event : "";
  return `${e.t}\u0001${e.device ?? ""}\u0001${e.ev}\u0001${extra}`;
}

/** Stat id → rating an event contributes, in iteration order. Other event types → nothing. */
export function eventRatings(e: LogEvent): [string, Rating][] {
  switch (e.ev) {
    case "answer":
      return Object.entries(e.ratings).filter((x): x is [string, Rating] => x[1] >= 1 && x[1] <= 4);
    case "skip":
      return e.statIds.map((id) => [id, AGAIN]);
    case "timeout":
      return (e.statIds ?? []).map((id) => [id, AGAIN]);
    case "exam_result":
      return Object.entries(e.stats ?? {}).map(([id, score]) => [id, rateExamScore(score)]);
    default:
      return [];
  }
}

export interface ReplayOptions {
  /** Stat id → SR seed (statSeeds), applied before the stat's first logged review. */
  seeds?: ReadonlyMap<string, Card>;
  /** Previous snapshot to resume from. */
  from?: ReplaySnapshot | null;
  scheduler?: FSRS;
}

/** Replays merged-log events (sorted by time, as `readMergedLog` returns them) into FSRS state per stat. */
export function replayLog(events: readonly (LogEvent | DeviceLogEvent)[], opts: ReplayOptions = {}): ReplaySnapshot {
  const seeds = opts.seeds ?? new Map<string, Card>();
  const f = opts.scheduler ?? DEFAULT_SCHEDULER;
  const seedKey = seedFingerprint(seeds);

  let start = 0;
  let hash = 0x811c9dc5;
  let states: Map<string, StatMemory> | null = null;
  const from = opts.from;
  if (from && from.seedKey === seedKey && from.count <= events.length) {
    let h = 0x811c9dc5;
    for (let i = 0; i < from.count; i++) h = hashString(eventKey(events[i]!), h);
    if (h === from.hash) {
      start = from.count;
      hash = h;
      states = new Map(from.states); // StatMemory objects are replaced, never mutated
    }
  }
  const resumed = states !== null;
  if (!states) {
    states = new Map();
    for (const [id, card] of seeds) states.set(id, { card, reviews: 0, lastRating: null, seeded: true });
  }

  for (let i = start; i < events.length; i++) {
    const e = events[i]!;
    hash = hashString(eventKey(e), hash);
    const ratings = eventRatings(e);
    if (!ratings.length) continue;
    const t = Date.parse(e.t);
    if (!Number.isFinite(t)) continue;
    for (const [id, rating] of ratings) {
      const prev = states.get(id);
      const card: Card = prev?.card ?? createEmptyCard<Card>(new Date(t));
      // Never review before the last review (a seed newer than an old log line, clock skew between devices).
      const last = card.last_review?.getTime() ?? -Infinity;
      // Exam evidence is stamped with the exam day, so a second line of the same exam (another device ran it before
      // the first sync) has the very same time: the first one stands.
      if (e.ev === "exam_result" && last === t) continue;
      const at = new Date(Math.max(t, last));
      const next = f.next(card, at, rating as Grade).card;
      states.set(id, { card: next, reviews: (prev?.reviews ?? 0) + 1, lastRating: rating, seeded: prev?.seeded ?? false });
    }
  }
  return { states, count: events.length, hash, seedKey, resumed };
}

/** R of a card at a time (FSRS forgetting curve with the scheduler's weights). 0 = never reviewed. */
export function retrievabilityAt(card: Card, at: Date, w: readonly number[] = DEFAULT_SCHEDULER.parameters.w): number {
  if (card.state === State.New || !card.last_review || card.stability <= 0) return 0;
  const elapsed = Math.max(0, (at.getTime() - card.last_review.getTime()) / DAY_MS);
  return forgetting_curve(w, elapsed, card.stability);
}

/** Mastery = R(now) × min(1, ln(1+S) / ln(1+120)) (plan §5.3); 0 when never reviewed. */
export function masteryAt(card: Card, now: Date, w?: readonly number[]): number {
  const r = retrievabilityAt(card, now, w);
  if (r <= 0) return 0;
  const depth = Math.min(1, Math.log(1 + card.stability) / Math.log(1 + DEEP_STABILITY_DAYS));
  return Math.max(0, Math.min(1, r * depth));
}

export interface MasteryOptions {
  now: Date;
  /** Tier of a stat (unknown stats count as detail). */
  tierOf?: (statId: string) => StatTier | undefined;
  /** Desired retention per tier (SharedSettings.retention). */
  retention: { core: number; detail: number };
  w?: readonly number[];
}

/** The real `MasterySource`: null = never practised; due = R(now) ≤ the tier's desired retention. */
export function fsrsMastery(snap: ReplaySnapshot, opts: MasteryOptions): MasterySource & { retrievability(statId: string): number } {
  const cache = new Map<string, StatMastery | null>();
  return {
    get(id) {
      if (cache.has(id)) return cache.get(id)!;
      const mem = snap.states.get(id);
      let m: StatMastery | null = null;
      if (mem && mem.card.state !== State.New) {
        const r = retrievabilityAt(mem.card, opts.now, opts.w);
        const target = opts.tierOf?.(id) === "core" ? opts.retention.core : opts.retention.detail;
        m = { mastery: masteryAt(mem.card, opts.now, opts.w), due: r <= target };
      }
      cache.set(id, m);
      return m;
    },
    retrievability(id) {
      const mem = snap.states.get(id);
      return mem ? retrievabilityAt(mem.card, opts.now, opts.w) : 0;
    },
  };
}

/** Exam readiness: mean R on the exam day over the exam's stats (never practised = 0). 0 for an empty scope. */
export function examReadiness(snap: ReplaySnapshot, statIds: readonly string[], examDay: Date, w?: readonly number[]): number {
  if (!statIds.length) return 0;
  let sum = 0;
  for (const id of statIds) {
    const mem = snap.states.get(id);
    if (mem) sum += retrievabilityAt(mem.card, examDay, w);
  }
  return sum / statIds.length;
}

// ---- cache (JSON) --------------------------------------------------------------------------------------------

export interface ReplaySnapshotJson {
  count: number;
  hash: number;
  seedKey: string;
  states: Record<string, { card: Record<string, unknown>; reviews: number; lastRating: Rating | null; seeded: boolean }>;
}

export function snapshotToJson(s: ReplaySnapshot): ReplaySnapshotJson {
  const states: ReplaySnapshotJson["states"] = {};
  for (const [id, m] of s.states) {
    states[id] = { ...m, card: { ...m.card, due: m.card.due.toISOString(), last_review: m.card.last_review?.toISOString() ?? null } };
  }
  return { count: s.count, hash: s.hash, seedKey: s.seedKey, states };
}

export function snapshotFromJson(j: ReplaySnapshotJson): ReplaySnapshot {
  const states = new Map<string, StatMemory>();
  for (const [id, m] of Object.entries(j.states)) {
    const c = m.card as unknown as Card & { due: string; last_review: string | null };
    const card: Card = { ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined } as Card;
    states.set(id, { card, reviews: m.reviews, lastRating: m.lastRating, seeded: m.seeded });
  }
  return { states, count: j.count, hash: j.hash, seedKey: j.seedKey, resumed: false };
}
