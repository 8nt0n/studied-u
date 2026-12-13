// Backlog counter (plan §6.1): due core stats that didn't fit into the Daily. Each Daily logs its count in the plan, so
// the trend comes from the merged log. "Keeps growing" = three planned days in a row, each higher than the one before.

import type { DeviceLogEvent, LogEvent } from "../model/log";

export interface BacklogPoint {
  day: string;
  backlog: number;
}

export interface BacklogAdvice {
  count: number;
  growing: boolean;
  /** Longer Daily to suggest; null while the backlog isn't growing. */
  suggestedMinutes: number | null;
}

/** Last planned backlog per day (oldest first), from the Daily session_start events. */
export function backlogHistory(events: readonly (LogEvent | DeviceLogEvent)[]): BacklogPoint[] {
  const byDay = new Map<string, number>();
  for (const e of events) if (e.ev === "session_start" && e.plan.kind === "daily" && typeof e.plan.backlog === "number") byDay.set(e.plan.day, e.plan.backlog);
  return [...byDay].map(([day, backlog]) => ({ day, backlog })).sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** About a minute per stat, worked off over a week; rounded up to 5 minutes, 5 to 15 minutes more. */
export function backlogAdvice(current: BacklogPoint, history: readonly BacklogPoint[], dailyMinutes: number): BacklogAdvice {
  const past = history.filter((p) => p.day < current.day);
  const last3 = [...past.slice(-2).map((p) => p.backlog), current.backlog];
  const growing = last3.length === 3 && last3[0]! < last3[1]! && last3[1]! < last3[2]!;
  if (!growing) return { count: current.backlog, growing: false, suggestedMinutes: null };
  const extra = Math.min(15, Math.max(5, Math.ceil(current.backlog / 7 / 5) * 5));
  return { count: current.backlog, growing: true, suggestedMinutes: Math.min(120, dailyMinutes + extra) };
}
