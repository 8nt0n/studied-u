// Which task a stat gets (plan §4.4): level by mastery, prefer tasks covering several due stats of one topic, no
// repeat within N days, fall back one level and queue a generation when nothing fits. Plus option shuffling.

import { isLesson, type Task, type TaskLevel } from "../model/task";

export interface LevelThresholds {
  /** Mastery (0–1) from which level 1 tasks are used. Default 0.4. */
  level1: number;
  /** From which level 2 tasks are used. Default 0.7. */
  level2: number;
}

export const DEFAULT_LEVELS: LevelThresholds = { level1: 0.4, level2: 0.7 };
export const DEFAULT_REPEAT_DAYS = 7;
const DAY_MS = 86_400_000;

export function levelFor(mastery: number, t: LevelThresholds = DEFAULT_LEVELS): TaskLevel {
  if (mastery >= t.level2) return 2;
  if (mastery >= t.level1) return 1;
  return 0;
}

export interface DueStat {
  id: string;
  /** 0–1 (MasterySource; never reviewed = 0). */
  mastery: number;
  /** Topic id (core/stats/topics.ts); stats of the same topic are bundled into one task when possible. */
  topic?: string | null;
  /** Practised by calculating (core/calc/kinds.ts isCalcStat): takes a calc task whenever one is there. */
  calc?: boolean;
}

export interface SelectOptions {
  now: Date;
  /** Stats with a task from a lost exam question get it first, at any level (Daily, plan §7.3). */
  boostExam?: boolean;
  levels?: LevelThresholds;
  repeatDays?: number;
  /** Task id → last time shown (bank.ts lastShown). */
  lastShown?: ReadonlyMap<string, number>;
  /** Disabled tasks (bank.ts flaggedTasks). */
  flagged?: { has(id: string): boolean };
  /** Tasks already used in this session. */
  exclude?: ReadonlySet<string>;
  /** Max picks (the session's budget); default: one per stat. */
  max?: number;
  random?: () => number;
  /**
   * Tasks to take first for a stat, at any of the levels it may use (Test-Prep: the exam's quiz pack, plan §15.4).
   * Exam tasks (boostExam) still come before them; calc tasks of calculation stats (DueStat.calc) come after them.
   */
  prefer?: (t: Task) => boolean;
}

export interface TaskPick {
  task: Task;
  /** The due stats this task covers (first = the stat it was chosen for). */
  statIds: string[];
  /** The level the first stat wanted. */
  wanted: TaskLevel;
  /** The task's level differs from `wanted`. */
  fallback: boolean;
}

export interface GenerateRequest {
  statId: string;
  level: TaskLevel;
}

export interface Selection {
  picks: TaskPick[];
  /** Stats without a task at their level (queue generate_tasks for them). */
  generate: GenerateRequest[];
  /** Due stats no task covers at all. */
  uncovered: string[];
}

/** Tasks the selection may use: linked to a stat, not flagged, not a lesson (explain, podcast), not shown recently. */
export function usableTasks(tasks: readonly Task[], o: Pick<SelectOptions, "now" | "repeatDays" | "lastShown" | "flagged" | "exclude">): Task[] {
  const minGap = (o.repeatDays ?? DEFAULT_REPEAT_DAYS) * DAY_MS;
  const now = o.now.getTime();
  return tasks.filter((t) => {
    if (!t.statIds.length || isLesson(t.type)) return false;
    if (o.flagged?.has(t.id) || o.exclude?.has(t.id)) return false;
    const last = o.lastShown?.get(t.id);
    return last === undefined || now - last >= minGap;
  });
}

/** Levels to try for a wanted level: itself, one below; level 0 has nothing below, so it may use level 1. */
const tryLevels = (w: TaskLevel): TaskLevel[] => (w === 0 ? [0, 1] : [w, (w - 1) as TaskLevel]);

/**
 * Picks tasks for due stats, in the given priority order. For each stat not yet covered: tasks at the wanted level,
 * else one level lower (level 0: one higher), preferring the task that covers the most other uncovered due stats of
 * the same topic (ties: fewer stats outside the due set, then random). A fallback or a miss adds a generate request.
 */
export function selectTasks(input: readonly DueStat[], tasks: readonly Task[], o: SelectOptions): Selection {
  const rnd = o.random ?? Math.random;
  const usable = usableTasks(tasks, o);
  // Questions lost in a real exam come first (plan §7.3), whatever their level.
  const examStats = new Set(o.boostExam ? usable.filter((t) => t.source === "exam").flatMap((t) => t.statIds) : []);
  const stats = examStats.size ? [...input.filter((s) => examStats.has(s.id)), ...input.filter((s) => !examStats.has(s.id))] : input;
  const byStat = new Map<string, Task[]>();
  for (const t of usable) for (const id of new Set(t.statIds)) byStat.set(id, [...(byStat.get(id) ?? []), t]);
  // Shown within repeatDays: only used when a stat has nothing else (e.g. one imported card per stat and no AI key),
  // the one shown longest ago first. Always comes with a generate request.
  const usableIds = new Set(usable.map((t) => t.id));
  const recent = usableTasks(tasks, { ...o, lastShown: undefined }).filter((t) => !usableIds.has(t.id));
  const recentByStat = new Map<string, Task[]>();
  for (const t of recent) for (const id of new Set(t.statIds)) recentByStat.set(id, [...(recentByStat.get(id) ?? []), t]);
  const due = new Map(stats.map((s) => [s.id, s]));
  const covered = new Set<string>();
  const used = new Set<string>();
  const sel: Selection = { picks: [], generate: [], uncovered: [] };
  const max = o.max ?? Infinity;

  for (const s of stats) {
    if (covered.has(s.id)) continue;
    if (sel.picks.length >= max) break;
    const wanted = levelFor(s.mastery, o.levels);
    let chosen: Task | null = null;
    const fromExam = examStats.has(s.id) ? (byStat.get(s.id) ?? []).filter((t) => t.source === "exam" && !used.has(t.id)).sort((a, b) => (a.id < b.id ? -1 : 1))[0] : undefined;
    const best = (cands: readonly Task[]): Task => {
      const scored = cands.map((t) => {
        const others = t.statIds.filter((id) => id !== s.id);
        const sameTopic = others.filter((id) => due.has(id) && !covered.has(id) && (s.topic == null || due.get(id)!.topic === s.topic)).length;
        const outside = others.filter((id) => !due.has(id)).length;
        return { t, sameTopic, outside, r: rnd() };
      });
      scored.sort((a, b) => b.sameTopic - a.sameTopic || a.outside - b.outside || a.r - b.r);
      return scored[0].t;
    };
    const atLevel = (level: TaskLevel) => (byStat.get(s.id) ?? []).filter((t) => t.level === level && !used.has(t.id));
    if (fromExam) chosen = fromExam;
    if (!chosen && o.prefer)
      for (const level of tryLevels(wanted)) {
        const cands = atLevel(level).filter(o.prefer);
        if (!cands.length) continue;
        chosen = best(cands);
        break;
      }
    // A calculation stat is practised by calculating, from level 1 on even while it still wants level 0: the level-0
    // tasks only ask about the method. Without an unused calc task, one is asked for and the stat takes another task.
    const calcLevel = (wanted === 0 ? 1 : wanted) as TaskLevel;
    let calcPick = false;
    if (!chosen && s.calc) {
      for (const level of calcLevel === 2 ? ([2, 1] as const) : ([1] as const)) {
        const cands = atLevel(level).filter((t) => t.type === "calc");
        if (!cands.length) continue;
        chosen = best(cands);
        calcPick = true;
        break;
      }
      if (!chosen) sel.generate.push({ statId: s.id, level: calcLevel });
    }
    if (!chosen)
      for (const level of tryLevels(wanted)) {
        const cands = atLevel(level);
        if (!cands.length) continue;
        chosen = best(cands);
        break;
      }
    let repeated = false;
    if (!chosen) {
      const shown = (id: string) => o.lastShown?.get(id) ?? 0;
      const levels = tryLevels(wanted);
      const cands = (recentByStat.get(s.id) ?? []).filter((t) => levels.includes(t.level) && !used.has(t.id));
      cands.sort((a, b) => shown(a.id) - shown(b.id) || levels.indexOf(a.level) - levels.indexOf(b.level) || (a.id < b.id ? -1 : 1));
      chosen = cands[0] ?? null;
      repeated = !!chosen;
    }
    if (!fromExam && !calcPick && (!chosen || chosen.level !== wanted || repeated) && !sel.generate.some((g) => g.statId === s.id && g.level === wanted))
      sel.generate.push({ statId: s.id, level: wanted });
    if (!chosen) {
      sel.uncovered.push(s.id);
      continue;
    }
    used.add(chosen.id);
    const ids = [s.id, ...chosen.statIds.filter((id) => id !== s.id && due.has(id) && !covered.has(id))];
    for (const id of ids) covered.add(id);
    sel.picks.push({ task: chosen, statIds: ids, wanted, fallback: !calcPick && (chosen.level !== wanted || repeated) });
  }
  return sel;
}

// ---------------------------------------------------------------------------------------------------------------
// Shuffling (you should learn the concept, not where the right answer sits)

/** Fisher–Yates; returns a permutation of 0..n-1. */
export function permutation(n: number, random: () => number = Math.random): number[] {
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

const isIdentity = (p: readonly number[]) => p.every((x, i) => x === i);

/**
 * A task as shown: `order[k]` = original index at display position k, for mc options, match right sides, order
 * steps and label choices (other types: identity / empty). Responses go back in ORIGINAL indexes (`toOriginal`).
 * Order tasks are never shown already solved.
 */
export interface PresentedTask {
  task: Task;
  order: number[];
}

export function presentTask(task: Task, random: () => number = Math.random): PresentedTask {
  let n = 0;
  switch (task.type) {
    case "mc":
      n = task.payload.options.length;
      break;
    case "match":
      n = task.payload.pairs.length;
      break;
    case "order":
      n = task.payload.steps.length;
      break;
    case "label":
      n = task.payload.choices?.length ?? 0;
      break;
    default:
      return { task, order: [] };
  }
  let order = permutation(n, random);
  for (let tries = 0; task.type === "order" && n > 1 && isIdentity(order) && tries < 10; tries++) order = permutation(n, random);
  if (task.type === "order" && n > 1 && isIdentity(order)) order = [...order.slice(1), order[0]];
  return { task, order };
}

/** Display positions → original indexes. */
export function toOriginal(p: PresentedTask, displayIndexes: readonly number[]): number[] {
  return displayIndexes.map((i) => (i >= 0 ? (p.order[i] ?? -1) : -1));
}
