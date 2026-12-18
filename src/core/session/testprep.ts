// Test-Prep planner (plan §6.2). Pure and deterministic, re-planned every study day from the current FSRS state.
//
// - Amount: minutes needed = Σ over the exam's scope (never reviewed ≈ 2 min, weak ≈ 1 min, okay ≈ 0.3 min).
//   Weak = mastery below the level-1 threshold (SharedSettings.taskLevels.level1).
// - Window: N = clamp(ceil(need / TEST_PREP_TARGET_MINUTES), testPrepMinDays, testPrepMaxDays) days before the exam.
//   Once a Test-Prep of the exam was started, the window stays open until the exam (no flicker when you do well).
// - Today's minutes = need / days left (incl. today). Doing well → need shrinks → the next days' sessions shrink.
// - Order: explanations (bank `explain` lessons) + warm-up tasks for new/weak stats first, then exam-style level-2
//   tasks for the rest. The day before the exam: mixed recall of practised stats only, nothing new, no lessons.
// - Detail stats are included (Dailys skip them).
// - Tasks from earlier exams of the subject (source "exam", ≤ EARLIER_EXAM_TASKS per session) come on top of the
//   minutes, right before the level-2 block; stats in the scope first. The day before only those in the scope.
// - Tasks of a quiz pack made for this exam (source "pack", origin.examId) are taken first for their stats (§15.4).

import { diffDays, studyDayStart } from "../clock";
import type { SessionPlan, SessionPlanItem } from "../model/session";
import type { SharedSettings } from "../model/settings";
import type { Task } from "../model/task";
import { DEFAULT_LEVELS, selectTasks, usableTasks, type GenerateRequest, type TaskPick } from "../tasks/select";
import { EXTEND_RESERVE_SECONDS, NO_TOPIC, defaultTopicNameOf, type PlanStat } from "./planner";
import { byId, seededRandom } from "./random";

/** Minutes per scope stat. */
export const PREP_MINUTES = { fresh: 2, weak: 1, ok: 0.3 } as const;
/** Tasks from earlier exams per Test-Prep. */
export const EARLIER_EXAM_TASKS = 3;
/** Minutes per day the window is sized for. */
export const TEST_PREP_TARGET_MINUTES = 10;

export interface PrepExam {
  /** Event id ("2026-11-02 Informatik Systeme Test"). */
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  subject?: string;
  /** Live scope (stat ids). */
  scope: readonly string[];
  /** Note path (SessionPlan.event). */
  path?: string;
}

export type TestPrepSettings = Pick<SharedSettings, "testPrepMinDays" | "testPrepMaxDays"> &
  Partial<Pick<SharedSettings, "taskLevels" | "taskRepeatDays" | "dayStart">>;

export interface TestPrepInput {
  day: string;
  exam: PrepExam;
  /** PlanStats (planStats) of all tiers; only the scope's are used. */
  stats: readonly PlanStat[];
  tasks: Readonly<Record<string, readonly Task[]>>;
  settings: TestPrepSettings;
  /** Display name of the exam's subject ("Informatik Systeme LK"). */
  subjectName?: string;
  /** A Test-Prep of this exam was started before `day` (keeps the window open). */
  started?: boolean;
  lastShown?: ReadonlyMap<string, number>;
  flagged?: { has(id: string): boolean };
  topicName?: (topicId: string) => string;
  at?: Date;
}

export interface TestPrepPlan {
  /** Null when the day is outside the window, after the exam, or nothing in the scope has a task. */
  plan: SessionPlan | null;
  title: string;
  sessionId: string;
  minutesNeeded: number;
  /** Window length in days. */
  windowDays: number;
  /** Days left before the exam including `day` (0 = exam day). */
  daysLeft: number;
  lastDay: boolean;
  generate: (GenerateRequest & { subject: string })[];
}

export type PrepClass = "fresh" | "weak" | "ok";

export function prepClass(s: Pick<PlanStat, "r" | "mastery">, levels = DEFAULT_LEVELS): PrepClass {
  if (s.r === null) return "fresh";
  return s.mastery < levels.level1 ? "weak" : "ok";
}

export function prepMinutesNeeded(stats: readonly Pick<PlanStat, "r" | "mastery">[], levels = DEFAULT_LEVELS): number {
  return stats.reduce((a, s) => a + PREP_MINUTES[prepClass(s, levels)], 0);
}

export function prepWindowDays(minutesNeeded: number, s: Pick<TestPrepSettings, "testPrepMinDays" | "testPrepMaxDays">): number {
  return Math.min(s.testPrepMaxDays, Math.max(s.testPrepMinDays, Math.ceil(minutesNeeded / TEST_PREP_TARGET_MINUTES)));
}

/** Route-safe slug of an event id. */
export function eventSlug(eventId: string): string {
  return eventId
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function testPrepSessionId(day: string, eventId: string): string {
  return `testprep-${day}-${eventSlug(eventId)}`;
}

/** "testprep-2026-10-30-2026-11-02-informatik-systeme-test" → {day, slug}. */
export function parseTestPrepId(id: string): { day: string; slug: string } | null {
  const m = /^testprep-(\d{4}-\d{2}-\d{2})-(.+)$/.exec(id);
  return m ? { day: m[1], slug: m[2] } : null;
}

export function testPrepTitle(subjectName: string | undefined): string {
  return `Test Prep - ${subjectName || "Exam"}`;
}

function byFaded(a: PlanStat, b: PlanStat): number {
  return (a.r ?? -1) - (b.r ?? -1) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function planTestPrep(input: TestPrepInput): TestPrepPlan {
  const { day, exam, settings } = input;
  const levels = settings.taskLevels ?? DEFAULT_LEVELS;
  const scope = new Set(exam.scope);
  const stats = input.stats.filter((s) => scope.has(s.id)).sort(byId);
  const minutesNeeded = Math.round(prepMinutesNeeded(stats, levels) * 10) / 10;
  const windowDays = prepWindowDays(minutesNeeded, settings);
  const daysLeft = diffDays(day, exam.date);
  // The day before: mixed recall of practised stats. If nothing was practised yet, plan like any other day instead
  // of an empty Test-Prep.
  const lastDay = daysLeft === 1 && input.stats.some((s) => scope.has(s.id) && s.r !== null);
  const sessionId = testPrepSessionId(day, exam.id);
  const title = testPrepTitle(input.subjectName);
  const out: TestPrepPlan = { plan: null, title, sessionId, minutesNeeded, windowDays, daysLeft, lastDay, generate: [] };
  if (daysLeft < 1 || !stats.length) return out;
  if (daysLeft > windowDays && !input.started) return out;

  const at = input.at ?? studyDayStart(day, settings.dayStart ?? "04:00");
  // The exam's quiz packs come first (plan §15.4).
  const prefer = (t: Task) => t.source === "pack" && t.origin?.examId === exam.id;
  const selectBase = { now: at, levels, repeatDays: settings.taskRepeatDays, lastShown: input.lastShown, flagged: input.flagged, prefer };
  const all = Object.values(input.tasks)
    .flat()
    .filter((t) => t.statIds.some((id) => scope.has(id)))
    .sort(byId);
  const rnd = seededRandom(`${day}|testprep|${exam.id}`);
  const subjectOf = new Map(stats.map((s) => [s.id, s.subject]));
  const segment = exam.subject ?? stats[0].subject;
  const pushGen = (g: readonly GenerateRequest[]) => {
    for (const r of g) out.generate.push({ ...r, subject: subjectOf.get(r.statId) ?? segment });
  };

  // Earlier exams of the same subject, also on stats outside this scope.
  const inScope = (t: Task) => t.statIds.some((id) => scope.has(id));
  const earlier = usableTasks(input.tasks[segment] ?? [], selectBase)
    .filter((t) => t.source === "exam" && t.origin?.examId !== exam.id && (!lastDay || inScope(t)))
    .sort((a, b) => Number(inScope(b)) - Number(inScope(a)) || (a.id < b.id ? -1 : 1))
    .slice(0, EARLIER_EXAM_TASKS);

  let minutes = lastDay ? minutesNeeded : minutesNeeded / daysLeft;
  minutes = Math.max(1, Math.ceil(minutes + earlier.reduce((a, t) => a + t.estSeconds, 0) / 60));
  const budget = minutes * 60;
  let free = budget > EXTEND_RESERVE_SECONDS * 2 ? budget - EXTEND_RESERVE_SECONDS : budget;
  const picked: { task: Task; statIds: string[] }[] = [];
  const used = new Set<string>();
  const take = (task: Task, statIds: string[]): boolean => {
    if (used.has(task.id) || task.estSeconds > free) return false;
    used.add(task.id);
    free -= task.estSeconds;
    picked.push({ task, statIds });
    return true;
  };
  const takePicks = (picks: readonly TaskPick[]) => {
    for (const p of picks) take(p.task, p.statIds);
  };

  if (lastDay) {
    // Mixed recall: practised stats only (nothing new), at their level, in a seeded mixed order.
    const practised = stats.filter((s) => s.r !== null);
    const sel = selectTasks(
      practised.map((s) => ({ id: s.id, mastery: s.mastery, topic: s.topic ?? null, calc: s.calc === true })),
      all,
      { ...selectBase, boostExam: true, random: rnd },
    );
    const picks = sel.picks.map((p) => ({ p, k: rnd() })).sort((a, b) => a.k - b.k).map((x) => x.p);
    takePicks(picks);
  } else {
    const early = stats.filter((s) => prepClass(s, levels) !== "ok").sort(byFaded);
    const later = stats.filter((s) => prepClass(s, levels) === "ok").sort(byFaded);
    // 1. Explanations for new/weak stats (AI mini lessons from the bank), then warm-up tasks at their level.
    const explains = new Map<string, Task>();
    for (const t of all) if (t.type === "explain" && !input.flagged?.has(t.id)) for (const id of t.statIds) explains.set(id, t);
    for (const s of early) {
      const lesson = explains.get(s.id);
      if (lesson) take(lesson, [s.id]);
    }
    const warm = selectTasks(
      early.map((s) => ({ id: s.id, mastery: s.mastery, topic: s.topic ?? null, calc: s.calc === true })),
      all,
      { ...selectBase, random: rnd, exclude: used },
    );
    pushGen(warm.generate);
    takePicks(warm.picks);
    for (const t of earlier) take(t, [...t.statIds]);
    // 2. Exam-style level-2 tasks (falls back to level 1) for the rest, then for the warmed-up stats.
    const examStyle = selectTasks(
      [...later, ...early].map((s) => ({ id: s.id, mastery: 1, topic: s.topic ?? null, calc: s.calc === true })),
      all,
      { ...selectBase, random: rnd, exclude: used },
    );
    pushGen(examStyle.generate.filter((g) => later.some((s) => s.id === g.statId)));
    takePicks(examStyle.picks);
  }

  const items: SessionPlanItem[] = picked.map(({ task, statIds }) => {
    const first = stats.find((s) => s.id === statIds[0]);
    return {
      task: task.id,
      statIds: [...statIds],
      subject: segment,
      topic: first?.topic ?? `${segment}/${NO_TOPIC}`,
      estSeconds: task.estSeconds,
      type: task.type,
      level: task.level,
    };
  });
  if (!items.length) return out;
  const topicName = input.topicName ?? defaultTopicNameOf;
  const topics: { id: string; name: string; budgetSeconds: number }[] = [];
  for (const it of items) {
    const t = topics.find((x) => x.id === it.topic);
    if (t) t.budgetSeconds += it.estSeconds;
    else topics.push({ id: it.topic!, name: topicName(it.topic!), budgetSeconds: it.estSeconds });
  }
  out.plan = {
    kind: "testprep",
    day,
    id: sessionId,
    minutes,
    items,
    ...(exam.path ? { event: exam.path } : { event: exam.id }),
    subjects: [{ id: segment, name: input.subjectName ?? segment, budgetSeconds: budget, topics }],
  };
  return out;
}
