import { defaultSharedSettings } from "../../src/core/model/settings";
import type { Task } from "../../src/core/model/task";
import type { PlanStat } from "../../src/core/session/planner";

export const settings = defaultSharedSettings();

export function card(id: string, statIds: string[], estSeconds = 30, level: 0 | 1 | 2 = 1): Task {
  return { id, type: "flashcard", statIds, level, estSeconds, payload: { front: id, back: id }, source: "card" };
}

export function mc(id: string, statIds: string[], estSeconds = 40, level: 0 | 1 | 2 = 0): Task {
  return { id, type: "mc", statIds, level, estSeconds, payload: { question: id, options: ["a", "b"], correct: [0] }, source: "ai" };
}

export function stat(id: string, subject: string, r: number | null, extra: Partial<PlanStat> = {}): PlanStat {
  return { id, subject, tier: "core", r, mastery: r === null ? 0 : 0.5, due: r !== null && r <= 0.9, topic: `${subject}/_/T${id[0]}`, ...extra };
}

/** One level-1 card per stat. */
export function bankFor(stats: readonly PlanStat[], est = 30): Record<string, Task[]> {
  const out: Record<string, Task[]> = {};
  for (const s of stats) (out[s.subject] ??= []).push(card(`t-${s.id}`, [s.id], est));
  return out;
}
