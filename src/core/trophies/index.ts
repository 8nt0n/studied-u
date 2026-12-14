// Trophies (plan §8.4). trophies.json = [{Name, Date, Description}] as in the spec, only the earned ones. The rules
// live here and compute everything from the merged log + event notes + mastery, so every device gets the same list:
// a trophy's Date is the study day it was reached, never "the day it was noticed". Merging never loses a trophy.

import { addDays, diffDays, studyDay } from "../clock";
import { PASS_SCORE } from "../fsrs/rating";
import type { DeviceLogEvent, LogEvent } from "../model/log";
import type { SessionPlan } from "../model/session";
import { isLesson } from "../model/task";
import { dayRecords } from "../session/calendar";
import { eventSlug, parseTestPrepId } from "../session/testprep";
import type { StorageAdapter } from "../storage/adapter";
import { tr, trk } from "../i18n";

type AnyEvent = LogEvent | DeviceLogEvent;

/** Keys exactly as in the user's spec. */
export interface TrophyRecord {
  Name: string;
  /** Study day "YYYY-MM-DD". */
  Date: string;
  Description: string;
}

export interface TrophyFacts {
  today: string;
  dayStart: string;
  events: readonly AnyEvent[];
  exams: readonly { id: string; title: string; date: string; grade: number | null }[];
  /** Mean mastery of each subject's core stats, with the day of its last review. */
  subjects: readonly { name: string; coreMastery: number; coreCount: number; lastDay: string | null }[];
}

export interface TrophyRule {
  name: string;
  icon: string;
  /** Shown while locked. */
  howTo: string;
  earned(f: Prepared): TrophyRecord[];
}

interface SessionFacts {
  plan: SessionPlan;
  completed: boolean;
  attempted: number;
  passed: number;
  misses: number;
}

interface Prepared extends TrophyFacts {
  sessions: SessionFacts[];
  /** Days with a finished Daily, sorted. */
  dailyDays: string[];
  /** Study day of every answered task, in log order. */
  answerDays: string[];
  /** Test-Prep ids the planner left empty. */
  emptyPreps: string[];
}

export const SUBJECT_CORE_THRESHOLD = 0.8;
export const SUBJECT_CORE_MIN_STATS = 5;
const FLAWLESS_MIN_TASKS = 5;
const COMEBACK_MIN_GAP = 3;
const WRAP_UP_HABIT = 4;

function prepare(f: TrophyFacts): Prepared {
  const byId = new Map<string, SessionFacts>();
  const answerDays: string[] = [];
  const emptyPreps: string[] = [];
  for (const e of f.events) {
    if (e.ev === "prep_empty") emptyPreps.push(e.session);
    if (e.ev === "session_start") {
      byId.set(e.session, { plan: e.plan, completed: false, attempted: 0, passed: 0, misses: 0 });
      continue;
    }
    if (e.ev !== "answer" && e.ev !== "skip" && e.ev !== "timeout" && e.ev !== "session_end") continue;
    const s = byId.get(e.session);
    if (e.ev === "answer") answerDays.push(s?.plan.day ?? studyDay(new Date(e.t), f.dayStart));
    if (!s) continue;
    if (e.ev === "session_end") s.completed ||= e.completed;
    else if (e.ev === "answer") {
      if (isLesson(s.plan.items.find((it) => it.task === e.task)?.type)) continue;
      s.attempted++;
      if (e.score >= PASS_SCORE) s.passed++;
      else s.misses++;
    } else {
      s.attempted++;
      s.misses++;
    }
  }
  const dailyDays = [...dayRecords(f.events).values()].filter((r) => r.dailyFinished).map((r) => r.day).sort();
  return { ...f, sessions: [...byId.values()], dailyDays, answerDays, emptyPreps };
}

/** First day a run of `n` consecutive finished Dailys was reached. */
function streakReached(days: readonly string[], n: number): string | null {
  let run = 0;
  let prev: string | null = null;
  for (const d of days) {
    run = prev !== null && addDays(prev, 1) === d ? run + 1 : 1;
    if (run >= n) return d;
    prev = d;
  }
  return null;
}

const one = (Name: string, Date: string | null | undefined, Description: string): TrophyRecord[] => (Date ? [{ Name, Date, Description }] : []);

function streakRule(name: string, icon: string, n: number): TrophyRule {
  return { name, icon, get howTo() {
      return tr("Finish the Daily {n} days in a row.", { n });
    }, earned: (f) => one(name, streakReached(f.dailyDays, n), tr("Finished the Daily {n} days in a row.", { n })) };
}

function taskCountRule(name: string, icon: string, n: number): TrophyRule {
  return { name, icon, get howTo() {
      return tr("Answer {n} tasks.", { n });
    }, earned: (f) => one(name, f.answerDays[n - 1], tr("Answered {n} tasks.", { n })) };
}

/** Every day from the first Test-Prep of an exam up to the day before it has a finished run or nothing to do. */
function preparedFor(f: Prepared, exam: TrophyFacts["exams"][number]): boolean {
  const slug = eventSlug(exam.id);
  const runs = f.sessions.filter((s) => s.plan.kind === "testprep" && parseTestPrepId(s.plan.id ?? "")?.slug === slug);
  if (!runs.length) return false;
  const done = new Set(runs.filter((r) => r.completed).map((r) => r.plan.day));
  for (const id of f.emptyPreps) {
    const p = parseTestPrepId(id);
    if (p?.slug === slug) done.add(p.day);
  }
  const first = runs.map((r) => r.plan.day).sort()[0];
  for (let d = first; d < exam.date; d = addDays(d, 1)) if (!done.has(d)) return false;
  return first < exam.date;
}

/**
 * Ids of today's Test-Preps the planner left empty, for exams already started and not noted yet. The log has to say so:
 * later days can't tell a day with nothing to do from a day that was skipped.
 */
export function emptyPrepSessions(plans: readonly { sessionId: string; plan: SessionPlan | null }[], events: readonly AnyEvent[], today: string): string[] {
  const started = new Set<string>();
  const known = new Set<string>();
  for (const e of events) {
    if (e.ev === "prep_empty") known.add(e.session);
    if (e.ev !== "session_start" || e.plan.kind !== "testprep") continue;
    known.add(e.session);
    const id = parseTestPrepId(e.plan.id ?? "");
    if (id && id.day < today) started.add(id.slug);
  }
  return plans.filter((p) => !p.plan?.items.length && !known.has(p.sessionId) && started.has(parseTestPrepId(p.sessionId)?.slug ?? "")).map((p) => p.sessionId);
}

export const TROPHY_RULES: readonly TrophyRule[] = [
  { name: trk("First Daily"), icon: "seedling_3d.png", get howTo() {
      return tr("Finish your first Daily.");
    }, earned: (f) => one("First Daily", f.dailyDays[0], tr("Finished your first Daily.")) },
  streakRule(trk("Week Streak"), "fire_3d.png", 7),
  streakRule(trk("Month Streak"), "high_voltage_3d.png", 30),
  streakRule(trk("Hundred Streak"), "crown_3d.png", 100),
  {
    name: trk("Fully Prepared"),
    icon: "graduation_cap_3d.png",
    get howTo() {
      return tr("Finish every Test-Prep before an exam.");
    },
    earned: (f) => {
      const exam = [...f.exams].sort((a, b) => (a.date < b.date ? -1 : 1)).find((e) => addDays(e.date, -1) <= f.today && preparedFor(f, e));
      return one("Fully Prepared", exam && addDays(exam.date, -1), exam ? tr("Finished every Test-Prep before {title}.", { title: exam.title }) : "");
    },
  },
  {
    name: trk("Top Grade"),
    icon: "1st_place_medal_3d.png",
    get howTo() {
      return tr("Get 13 points or more in an exam.");
    },
    earned: (f) => {
      const exam = f.exams.filter((e) => (e.grade ?? -1) >= 13).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
      return one("Top Grade", exam?.date, exam ? tr("{grade} points in {title}.", { grade: exam.grade, title: exam.title }) : "");
    },
  },
  {
    name: trk("Perfect Exam"),
    icon: "hundred_points_3d.png",
    get howTo() {
      return tr("Get 15 points in an exam.");
    },
    earned: (f) => {
      const exam = f.exams.filter((e) => e.grade === 15).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
      return one("Perfect Exam", exam?.date, exam ? tr("15 points in {title}.", { title: exam.title }) : "");
    },
  },
  {
    name: trk("Core Master"),
    icon: "brain_3d.png",
    get howTo() {
      return tr("Reach {percent} % on a subject's core stats.", { percent: SUBJECT_CORE_THRESHOLD * 100 });
    },
    earned: (f) => f.subjects.filter((s) => s.coreCount >= SUBJECT_CORE_MIN_STATS && s.coreMastery >= SUBJECT_CORE_THRESHOLD).flatMap((s) => one(`Core Master: ${s.name}`, s.lastDay ?? f.today, tr("{name}: core stats at {1} %.", { name: s.name, "1": SUBJECT_CORE_THRESHOLD * 100 }))),
  },
  {
    name: trk("Flawless Daily"),
    icon: "bullseye_3d.png",
    get howTo() {
      return tr("Get every task right in a Daily with at least {n} tasks.", { n: FLAWLESS_MIN_TASKS });
    },
    earned: (f) => {
      const days = f.sessions.filter((s) => s.plan.kind === "daily" && s.completed && s.attempted >= FLAWLESS_MIN_TASKS && s.misses === 0).map((s) => s.plan.day).sort();
      return one("Flawless Daily", days[0], tr("Got every task of a Daily right."));
    },
  },
  {
    name: trk("Extra Mile"),
    icon: "flexed_biceps_3d_default.png",
    get howTo() {
      return tr("Finish a Repeatly, Focus or Test-Prep on top of the Daily.");
    },
    earned: (f) => {
      const finished = new Set(f.dailyDays);
      const days = f.sessions.filter((s) => s.completed && s.plan.kind !== "daily" && s.plan.kind !== "wrapup" && finished.has(s.plan.day)).map((s) => s.plan.day).sort();
      return one("Extra Mile", days[0], tr("Finished an extra session on top of the Daily."));
    },
  },
  {
    name: trk("Comeback"),
    icon: "counterclockwise_arrows_button_3d.png",
    get howTo() {
      return tr("Finish a Daily after a break of {n} days or more.", { n: COMEBACK_MIN_GAP });
    },
    earned: (f) => one("Comeback", f.dailyDays.find((d, i) => i > 0 && diffDays(f.dailyDays[i - 1], d) > COMEBACK_MIN_GAP), tr("Came back after a break and finished the Daily.")),
  },
  taskCountRule(trk("Hundred Tasks"), "books_3d.png", 100),
  taskCountRule(trk("Thousand Tasks"), "gem_stone_3d.png", 1000),
  {
    name: trk("Reflective"),
    icon: "memo_3d.png",
    get howTo() {
      return tr("Finish your first Wrap-Up.");
    },
    earned: (f) => one("Reflective", wrapUpDays(f)[0], tr("Finished your first Wrap-Up.")),
  },
  {
    name: trk("Monthly Review"),
    icon: "calendar_3d.png",
    get howTo() {
      return tr("Finish {n} Wrap-Ups.", { n: WRAP_UP_HABIT });
    },
    earned: (f) => one("Monthly Review", wrapUpDays(f)[WRAP_UP_HABIT - 1], tr("Finished {WRAP_UP_HABIT} Wrap-Ups.", { WRAP_UP_HABIT })),
  },
];

function wrapUpDays(f: Prepared): string[] {
  return [...new Set(f.sessions.filter((s) => s.plan.kind === "wrapup" && s.completed).map((s) => s.plan.day))].sort();
}

/** The icon file for a Name: known rule, else the name as an emoji file ("Rocket" → rocket_3d.png). */
export function trophyIcon(name: string): string {
  const rule = TROPHY_RULES.find((r) => r.name === name || name.startsWith(`${r.name}:`));
  if (rule) return rule.icon;
  const slug = name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
  return `${slug || "sports_medal"}_3d.png`;
}

export const FALLBACK_TROPHY_ICON = "sports_medal_3d.png";

export function earnedTrophies(facts: TrophyFacts): TrophyRecord[] {
  const f = prepare(facts);
  return TROPHY_RULES.flatMap((r) => r.earned(f));
}

/** Rules with nothing earned yet (a repeating rule such as Core Master stays out once it has one). */
export function lockedRules(list: readonly TrophyRecord[]): TrophyRule[] {
  return TROPHY_RULES.filter((r) => !list.some((t) => t.Name === r.name || t.Name.startsWith(`${r.name}:`)));
}

/** Union by Name, the earlier Date wins; entries only in the file stay (the user's own). Sorted, so it is idempotent. */
export function mergeTrophies(file: readonly TrophyRecord[], earned: readonly TrophyRecord[]): { list: TrophyRecord[]; changed: boolean; added: TrophyRecord[] } {
  const byName = new Map(file.map((t) => [t.Name, { ...t }]));
  const added: TrophyRecord[] = [];
  let changed = false;
  for (const t of earned) {
    const have = byName.get(t.Name);
    if (!have) {
      byName.set(t.Name, { ...t });
      added.push(t);
      changed = true;
    } else if (t.Date < have.Date) {
      have.Date = t.Date;
      changed = true;
    }
  }
  const list = [...byName.values()].sort((a, b) => (a.Date === b.Date ? (a.Name < b.Name ? -1 : 1) : a.Date < b.Date ? -1 : 1));
  return { list, changed: changed || list.some((t, i) => t.Name !== file[i]?.Name), added };
}

/** Toasts in one go at most: a device that was away for weeks shouldn't play them all. */
export const MAX_TOASTS = 3;

/** The trophies to announce: not seen on this device, newest last. */
export function toastsFor(list: readonly TrophyRecord[], seen: ReadonlySet<string>): TrophyRecord[] {
  return list.filter((t) => !seen.has(t.Name)).slice(-MAX_TOASTS);
}

export const TROPHIES_PATH = "trophies.json";

/** Tolerant reader: anything that isn't a list of records reads as empty (the rules rebuild it). */
export function parseTrophies(text: string): TrophyRecord[] {
  try {
    const raw = JSON.parse(text) as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((t: Partial<TrophyRecord> | null) => (t && typeof t.Name === "string" && typeof t.Date === "string" ? [{ Name: t.Name, Date: t.Date, Description: typeof t.Description === "string" ? t.Description : "" }] : []));
  } catch {
    return [];
  }
}

/** Reads trophies.json, adds what the rules found and writes it only if something changed. */
export async function syncTrophies(storage: StorageAdapter, facts: TrophyFacts): Promise<{ list: TrophyRecord[]; added: TrophyRecord[] }> {
  const file = (await storage.exists(TROPHIES_PATH)) ? parseTrophies(await storage.readText(TROPHIES_PATH)) : [];
  const { list, changed, added } = mergeTrophies(file, earnedTrophies(facts));
  if (changed) await storage.writeText(TROPHIES_PATH, `${JSON.stringify(list, null, 2)}\n`);
  return { list, added };
}

/** A trophy's name in the current language. Stored names stay English; "Core Master: Mathe" keeps the subject. */
export function trophyName(name: string): string {
  const m = /^Core Master: (.+)$/.exec(name);
  return m ? `${tr("Core Master")}: ${m[1]}` : tr(name);
}
