// When podcasts are made and where they go in a session: stats that are new or weak, at most one in a session, right
// before the first task of its stat, so you hear it and then practise it. The session grows by the podcast's length.

import type { SessionPlan, SessionPlanItem } from "../model/session";
import type { Task } from "../model/task";

const DAY_MS = 86_400_000;
/** Same podcast again after this many days at the earliest. */
const REPEAT_DAYS = 30;
const PODCASTS_PER_DAY = 2;

/** Stats of a plan that should get a podcast, in plan order: weak, and none made yet. */
export function podcastsWanted(plan: Pick<SessionPlan, "items">, tasks: readonly Task[], weak: ReadonlySet<string>, max = PODCASTS_PER_DAY): string[] {
  const made = new Set(tasks.filter((t) => t.type === "podcast").flatMap((t) => t.statIds));
  const out = new Set<string>();
  for (const it of plan.items) for (const id of it.statIds) if (weak.has(id) && !made.has(id) && out.size < max) out.add(id);
  return [...out];
}

export interface InsertPodcastOptions {
  tasks: readonly Task[];
  weak: ReadonlySet<string>;
  now: Date;
  lastShown: ReadonlyMap<string, number>;
  flagged: { has(taskId: string): boolean };
  /** Has this device got the audio file yet? Sync may still be on its way. */
  hasAudio: (path: string) => boolean;
}

export function insertPodcast(plan: SessionPlan, o: InsertPodcastOptions): SessionPlan {
  if (plan.items.some((i) => i.type === "podcast")) return plan;
  const ready = o.tasks.filter((t): t is Task & { type: "podcast" } => {
    if (t.type !== "podcast" || o.flagged.has(t.id) || !o.hasAudio(t.payload.audio)) return false;
    const last = o.lastShown.get(t.id);
    return last === undefined || o.now.getTime() - last >= REPEAT_DAYS * DAY_MS;
  });
  for (const [i, item] of plan.items.entries()) {
    const task = ready.find((t) => t.statIds.some((id) => o.weak.has(id) && item.statIds.includes(id)));
    if (!task) continue;
    const est = task.estSeconds;
    const added: SessionPlanItem = { task: task.id, statIds: [...task.statIds], estSeconds: est, type: "podcast", level: task.level, ...(item.subject ? { subject: item.subject } : {}), ...(item.topic ? { topic: item.topic } : {}) };
    const out: SessionPlan = { ...plan, items: [...plan.items.slice(0, i), added, ...plan.items.slice(i)], minutes: plan.minutes + Math.ceil(est / 60) };
    if (plan.subjects)
      out.subjects = plan.subjects.map((s) =>
        s.id !== item.subject ? s : { ...s, budgetSeconds: s.budgetSeconds + est, topics: s.topics.map((t) => (t.id === item.topic ? { ...t, budgetSeconds: t.budgetSeconds + est } : t)) },
      );
    return out;
  }
  return plan;
}
