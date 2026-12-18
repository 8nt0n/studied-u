// Repeatly (plan §6.3), Focus (§6.4), the sessions/<id>.json store and the Phase 4 TO-DO sources. Pure except the
// store, which only talks to a StorageAdapter.
//
// - Repeatly: offered on the Results screen. Per skipped stat: an `explain` lesson → 1–2 easier tasks → the skipped
//   task again. A calculation with a wrong result comes back as a variant with other numbers (same `family`,
//   plan §15.6), resolved when the session opens; without a variant it is the same task again. The lesson is resolved when the session opens (resolveExplain): the newest AI `explain` task of the
//   bank (job queued when the Repeatly is created and a key exists), else an offline lesson from the anchored note
//   block, so it works without AI.
// - Focus: strictly the chosen stats, all levels; start now (scheduledFor = today) or on a day, repeat for N days.
//   Planned on the fly per day (planFocus).
// - Run ids: `<session id>--<day>` (a Focus repeated over 3 days has 3 runs).

import { calcFamily } from "../calc/generate";
import { addDays, diffDays, isoTimestamp } from "../clock";
import type { DeviceLogEvent, LogEvent } from "../model/log";
import type { Session, SessionKind, SessionPlan, SessionPlanItem } from "../model/session";
import { isLesson, type Task, type TaskLevel } from "../model/task";
import { readJson, writeJson, type JsonSpec } from "../storage/json";
import type { StorageAdapter } from "../storage/adapter";
import { usableTasks, type LevelThresholds } from "../tasks/select";
import type { TodoEntry, TodoSources } from "./calendar";
import { EXTEND_RESERVE_SECONDS, NO_TOPIC, type PlanStat } from "./planner";
import { byId } from "./random";
import type { RepeatlyOffer } from "./results";
import type { TestPrepPlan } from "./testprep";

type AnyEvent = LogEvent | DeviceLogEvent;

export const SESSIONS_FOLDER = "sessions";
/** Placeholder task id of a Repeatly lesson, resolved when the session opens. */
export const EXPLAIN_PLACEHOLDER = "explain:";
/** Placeholder of a calc variant in a Repeatly: `variant:<id of the task answered wrongly>`. */
export const VARIANT_PLACEHOLDER = "variant:";
export const OFFLINE_EXPLAIN_PREFIX = "explain-offline-";
export const EXPLAIN_SECONDS = 60;
export const FOCUS_MAX_MINUTES = 20;
/** A "Practise pack" run (plan §15.4) may be longer: a pack is made to be worked through. */
export const PACK_MAX_MINUTES = 30;
export const MAX_EASIER = 2;

// ---- run ids ---------------------------------------------------------------------------------------------------

export function runId(sessionId: string, day: string): string {
  return `${sessionId}--${day}`;
}

export function parseRunId(id: string): { session: string; day: string } | null {
  const m = /^(.+)--(\d{4}-\d{2}-\d{2})$/.exec(id);
  return m ? { session: m[1], day: m[2] } : null;
}

/** Study days a stored session runs on (Repeatly: its day; Focus: scheduledFor + repeatDays − 1). */
export function sessionDays(s: Pick<Session, "scheduledFor" | "repeatDays" | "created">, fallbackDay: string): string[] {
  const start = s.scheduledFor ?? fallbackDay;
  const n = Math.max(1, Math.floor(s.repeatDays ?? 1));
  return Array.from({ length: n }, (_, i) => addDays(start, i));
}

// ---- store -----------------------------------------------------------------------------------------------------

const SESSION_SPEC: JsonSpec<Session | null> = {
  version: 1,
  defaults: () => null,
  normalize: (d) => (isSession(d) ? d : null),
};

function isSession(d: unknown): d is Session {
  if (!d || typeof d !== "object") return false;
  const s = d as Partial<Session>;
  return typeof s.id === "string" && (s.kind === "repeatly" || s.kind === "focus") && Array.isArray(s.statIds) && typeof s.created === "string";
}

const safeId = (id: string) => /^[A-Za-z0-9._-]+$/.test(id) && !id.includes("..");

/** sessions/<id>.json (synced; any device may write; one file per session, so no merge is needed). */
export class SessionStore {
  constructor(private readonly storage: StorageAdapter) {}

  path(id: string): string {
    if (!safeId(id)) throw new Error(`Invalid session id “${id}”.`);
    return `${SESSIONS_FOLDER}/${id}.json`;
  }

  async get(id: string): Promise<Session | null> {
    if (!safeId(id)) return null;
    try {
      return await readJson(this.storage, this.path(id), SESSION_SPEC);
    } catch {
      return null;
    }
  }

  async put(s: Session): Promise<void> {
    if (!(await this.storage.exists(SESSIONS_FOLDER))) await this.storage.mkdir(SESSIONS_FOLDER);
    await writeJson(this.storage, this.path(s.id), s, SESSION_SPEC);
  }

  async list(): Promise<Session[]> {
    if (!(await this.storage.exists(SESSIONS_FOLDER))) return [];
    const { files } = await this.storage.list(SESSIONS_FOLDER);
    const out: Session[] = [];
    for (const f of files) {
      const name = f.split("/").pop()!;
      if (!name.endsWith(".json")) continue;
      const s = await this.get(name.slice(0, -5));
      if (s) out.push(s);
    }
    return out.sort(byId);
  }
}

// ---- Repeatly ----------------------------------------------------------------------------------------------------

export interface RepeatlyInput {
  offer: RepeatlyOffer;
  /** Study day it runs on (today or tomorrow). */
  day: string;
  /** All tasks (bank of every subject). */
  tasks: readonly Task[];
  now: Date;
  flagged?: { has(id: string): boolean };
}

export function repeatlySessionId(fromSession: string): string {
  return `repeatly-${fromSession}`;
}

/** Tasks for the stat that are easier than `than` (lower level; level 0 → other level-0 tasks), easiest first. */
export function easierTasks(statId: string, than: Task | undefined, tasks: readonly Task[], o: { now: Date; flagged?: { has(id: string): boolean }; exclude?: ReadonlySet<string> }): Task[] {
  const lvl: TaskLevel = than?.level ?? 1;
  const usable = usableTasks(tasks, { now: o.now, repeatDays: 0, flagged: o.flagged, exclude: o.exclude });
  return usable
    .filter((t) => t.statIds.includes(statId) && t.id !== than?.id && (t.level < lvl || (lvl === 0 && t.level === 0)))
    .sort((a, b) => a.level - b.level || a.estSeconds - b.estSeconds || (a.id < b.id ? -1 : 1));
}

/** Another task of the same calc family (other numbers), newest first; null when there is none. */
export function calcVariant(of: Task, tasks: readonly Task[], o: { now: Date; flagged?: { has(id: string): boolean } }): Task | null {
  const family = calcFamily(of);
  if (!family) return null;
  const usable = usableTasks(tasks, { now: o.now, repeatDays: 0, flagged: o.flagged });
  return usable.filter((t) => t.id !== of.id && calcFamily(t) === family).sort((a, b) => ((b.created ?? "") > (a.created ?? "") ? 1 : (b.created ?? "") < (a.created ?? "") ? -1 : a.id < b.id ? -1 : 1))[0] ?? null;
}

const item = (task: Pick<Task, "id" | "estSeconds" | "type" | "level">, statIds: readonly string[]): SessionPlanItem => ({
  task: task.id,
  statIds: [...statIds],
  estSeconds: task.estSeconds,
  type: task.type,
  level: task.level,
});

/** The Repeatly session file for an offer: per skipped stat explain → 1–2 easier tasks → the skipped task again. */
export function buildRepeatly(input: RepeatlyInput): Session {
  const byTask = new Map(input.tasks.map((t) => [t.id, t]));
  const items: SessionPlanItem[] = [];
  const explained = new Set<string>();
  const used = new Set<string>(input.offer.tasks.map((t) => t.task));
  for (const sk of input.offer.tasks) {
    const skipped = byTask.get(sk.task);
    for (const statId of sk.statIds) {
      if (explained.has(statId)) continue;
      explained.add(statId);
      items.push({ task: EXPLAIN_PLACEHOLDER + statId, statIds: [statId], estSeconds: EXPLAIN_SECONDS, type: "explain", level: 0 });
      for (const t of easierTasks(statId, skipped, input.tasks, { now: input.now, flagged: input.flagged, exclude: used }).slice(0, MAX_EASIER)) {
        used.add(t.id);
        items.push(item(t, t.statIds.filter((id) => sk.statIds.includes(id) || id === statId)));
      }
    }
    if (!skipped) continue;
    if (sk.reason === "wrong" && skipped.type === "calc") items.push({ ...item(skipped, sk.statIds), task: VARIANT_PLACEHOLDER + skipped.id });
    else items.push(item(skipped, sk.statIds));
  }
  return {
    id: repeatlySessionId(input.offer.fromSession),
    kind: "repeatly",
    title: "Repeatly",
    created: isoTimestamp(input.now),
    scheduledFor: input.day,
    statIds: [...input.offer.statIds],
    items,
    fromSession: input.offer.fromSession,
  };
}

export interface ExplainSource {
  file: string;
  headingPath: readonly string[];
  text: string;
}

/** Most characters an offline lesson takes from the note. */
export const EXPLAIN_SOURCE_CHARS = 1200;

/**
 * The note text behind a stat: its anchored block plus the unanchored blocks right after it under the same heading
 * (a stat often anchors only a bold line; the explanation follows in the next bullets), capped at EXPLAIN_SOURCE_CHARS.
 */
export function explainSource(
  file: string,
  blocks: readonly { text: string; headingPath: readonly string[]; anchor?: string | null }[],
  anchor: string,
): ExplainSource | null {
  const i = blocks.findIndex((b) => b.anchor === anchor);
  if (i < 0) return null;
  const first = blocks[i];
  const key = first.headingPath.join("\u0000");
  const parts = [first.text.trim()];
  let len = parts[0].length;
  for (const b of blocks.slice(i + 1)) {
    if (b.anchor || b.headingPath.join("\u0000") !== key) break;
    const t = b.text.trim();
    if (!t) continue;
    if (len + t.length > EXPLAIN_SOURCE_CHARS) break;
    parts.push(t);
    len += t.length;
  }
  return { file, headingPath: first.headingPath, text: parts.join("\n\n") };
}

/** Offline mini lesson: the stat and its anchored note block (works without an AI key). */
export function offlineExplainTask(stat: { id: string; text: string }, source: ExplainSource | null): Task & { type: "explain" } {
  const heading = source?.headingPath.length ? `**${source.headingPath.join(" › ")}**\n\n` : "";
  const note = source ? `\n\n*${(source.file.split("/").pop() ?? source.file).replace(/\.md$/i, "")}*` : "";
  const markdown = source ? `${heading}${source.text.trim()}${note}` : stat.text;
  const words = markdown.split(/\s+/).length;
  return {
    id: OFFLINE_EXPLAIN_PREFIX + stat.id,
    type: "explain",
    statIds: [stat.id],
    level: 0,
    // ~120 words a minute: a lesson that runs out of time while being read becomes a timeout (and a Repeatly offer).
    estSeconds: Math.max(30, Math.min(240, Math.round(words / 2))),
    payload: { title: stat.text, markdown },
    source: "ai",
  };
}

/** Newest AI explain task of the bank for a stat (by created, then id). */
export function bankExplain(statId: string, tasks: readonly Task[], flagged?: { has(id: string): boolean }): Task | null {
  const c = tasks.filter((t) => t.type === "explain" && t.statIds.includes(statId) && !flagged?.has(t.id));
  c.sort((a, b) => ((b.created ?? "") < (a.created ?? "") ? -1 : (b.created ?? "") > (a.created ?? "") ? 1 : a.id < b.id ? -1 : 1));
  return c[0] ?? null;
}

// ---- Focus -----------------------------------------------------------------------------------------------------

export interface FocusRequest {
  statIds: readonly string[];
  /** "Spiralmodell" (topic or stat label). */
  label: string;
  /** "now" = today, or a study day. */
  when: string;
  /** Repeat on N consecutive days (default 1). */
  repeatDays?: number;
  today: string;
  now: Date;
}

export function focusSessionId(now: Date, label: string): string {
  const slug = label
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  const stamp = isoTimestamp(now).replace(/[-:]/g, "").replace(/\..*$/, "");
  return `focus-${stamp}${slug ? `-${slug}` : ""}`;
}

/** Validates and builds a Focus session file (the Phase 5 agent tool create_focus calls this too). */
export function buildFocus(r: FocusRequest): Session {
  const statIds = [...new Set(r.statIds)];
  if (!statIds.length) throw new Error("A Focus needs at least one stat.");
  const day = r.when === "now" ? r.today : r.when;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`Invalid day “${r.when}”.`);
  if (diffDays(r.today, day) < 0) throw new Error("A Focus can't be scheduled in the past.");
  const repeatDays = Math.max(1, Math.min(30, Math.floor(r.repeatDays ?? 1)));
  const s: Session = { id: focusSessionId(r.now, r.label), kind: "focus", title: r.label, created: isoTimestamp(r.now), scheduledFor: day, statIds };
  if (repeatDays > 1) s.repeatDays = repeatDays;
  return s;
}

export interface FocusPlanInput {
  session: Session;
  day: string;
  stats: readonly PlanStat[];
  tasks: readonly Task[];
  now: Date;
  levels?: LevelThresholds;
  lastShown?: ReadonlyMap<string, number>;
  flagged?: { has(id: string): boolean };
  repeatDays?: number;
}

/**
 * One Focus run: strictly the session's stats, all levels: one task per level each (level 0 → 1 → 2, weakest stat
 * first, so it climbs), up to FOCUS_MAX_MINUTES. Tasks shown within repeatDays come last (not left out: the stats are fixed).
 */
export function planFocus(input: FocusPlanInput): SessionPlan {
  if (input.session.pack) return planPackRun(input, input.session.pack);
  const ids = new Set(input.session.statIds);
  const stats = input.stats.filter((s) => ids.has(s.id)).sort((a, b) => (a.r ?? -1) - (b.r ?? -1) || (a.id < b.id ? -1 : 1));
  const usable = new Set(usableTasks(input.tasks, { now: input.now, repeatDays: input.repeatDays, lastShown: input.lastShown, flagged: input.flagged }).map((t) => t.id));
  const pool = input.tasks.filter((t) => !isLesson(t.type) && !input.flagged?.has(t.id) && t.statIds.some((id) => ids.has(id))).sort(byId);
  const used = new Set<string>();
  const items: SessionPlanItem[] = [];
  let free = FOCUS_MAX_MINUTES * 60 - EXTEND_RESERVE_SECONDS;
  // First pass: tasks from lost exam questions (plan §7.3), then one task per level.
  for (const level of ["exam", 0, 1, 2] as (TaskLevel | "exam")[]) {
    for (const s of stats) {
      const cands = pool.filter((t) => (level === "exam" ? t.source === "exam" : t.level === level) && t.statIds.includes(s.id) && !used.has(t.id));
      // A calculation stat calculates at levels 1–2 (calc tasks before the questions about the method).
      const calcFirst = (t: Task) => Number(s.calc === true && t.type === "calc");
      cands.sort((a, b) => Number(usable.has(b.id)) - Number(usable.has(a.id)) || calcFirst(b) - calcFirst(a) || (a.id < b.id ? -1 : 1));
      const t = cands[0];
      if (!t || t.estSeconds > free || (level === "exam" && !usable.has(t.id))) continue;
      used.add(t.id);
      free -= t.estSeconds;
      items.push({ ...item(t, t.statIds.filter((id) => ids.has(id))), subject: "focus", topic: s.topic ?? `focus/${NO_TOPIC}` });
    }
  }
  return segmentPlan("focus", input.day, runId(input.session.id, input.day), input.session.title ?? "Focus", items);
}

/** Pack tasks (source "pack") of a pack folder ("packs/<folder>"), not flagged, linked to a stat. */
export function packTasks(tasks: readonly Task[], folder: string, flagged?: { has(id: string): boolean }): Task[] {
  return tasks.filter((t) => t.source === "pack" && t.origin?.file === folder && t.statIds.length > 0 && !flagged?.has(t.id));
}

/** Exam id → pack folder → tasks a "Practise pack" run can use (packTasks without lessons), for the exam page and Home. */
export function packsByExam(tasks: Iterable<Task>, flagged?: { has(id: string): boolean }): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const t of tasks) {
    const exam = t.origin?.examId;
    const folder = t.origin?.file;
    if (t.source !== "pack" || !exam || !folder || !t.statIds.length || isLesson(t.type) || flagged?.has(t.id)) continue;
    let byFolder = out.get(exam);
    if (!byFolder) out.set(exam, (byFolder = new Map<string, number>()));
    byFolder.set(folder, (byFolder.get(folder) ?? 0) + 1);
  }
  return out;
}

/**
 * A "Practise pack" run: only that pack's tasks (no lessons), level 0 → 1 → 2 and the weakest stat first within a
 * level, up to PACK_MAX_MINUTES. Tasks shown within repeatDays come last.
 */
function planPackRun(input: FocusPlanInput, folder: string): SessionPlan {
  const r = new Map(input.stats.map((s) => [s.id, s.r ?? -1]));
  const usable = new Set(usableTasks(input.tasks, { now: input.now, repeatDays: input.repeatDays, lastShown: input.lastShown, flagged: input.flagged }).map((t) => t.id));
  const weakest = (t: Task) => Math.min(...t.statIds.map((id) => r.get(id) ?? -1));
  const pool = packTasks(input.tasks, folder, input.flagged)
    .filter((t) => !isLesson(t.type))
    .sort((a, b) => Number(usable.has(b.id)) - Number(usable.has(a.id)) || a.level - b.level || weakest(a) - weakest(b) || (a.id < b.id ? -1 : 1));
  let free = PACK_MAX_MINUTES * 60 - EXTEND_RESERVE_SECONDS;
  const items: SessionPlanItem[] = [];
  for (const t of pool) {
    if (t.estSeconds > free) continue;
    free -= t.estSeconds;
    items.push({ ...item(t, t.statIds), subject: "focus", topic: `focus/${NO_TOPIC}` });
  }
  return segmentPlan("focus", input.day, runId(input.session.id, input.day), input.session.title ?? "Pack", items);
}

/** A Focus session that practises one quiz pack (plan §15.4); its stats are the pack's. */
export function buildPackFocus(r: { folder: string; title: string; tasks: readonly Task[]; today: string; now: Date }): Session {
  const statIds = [...new Set(packTasks(r.tasks, r.folder).flatMap((t) => t.statIds))].sort();
  if (!statIds.length) throw new Error("This pack has no tasks to practise yet: packs are imported on your main device.");
  return { id: focusSessionId(r.now, `pack ${r.title}`), kind: "focus", title: r.title, created: isoTimestamp(r.now), scheduledFor: r.today, statIds, pack: r.folder };
}

/** A plan with one timeline row holding every item (budget = all items + one +30 s). */
export function segmentPlan(kind: SessionKind, day: string, id: string, name: string, items: SessionPlanItem[]): SessionPlan {
  const seg = kind;
  const its = items.map((it) => ({ ...it, subject: seg, topic: it.topic ?? `${seg}/${NO_TOPIC}` }));
  const total = its.reduce((a, it) => a + it.estSeconds, 0);
  const topics: { id: string; name: string; budgetSeconds: number }[] = [];
  for (const it of its) {
    const t = topics.find((x) => x.id === it.topic);
    if (t) t.budgetSeconds += it.estSeconds;
    else topics.push({ id: it.topic, name: name, budgetSeconds: it.estSeconds });
  }
  return {
    kind,
    day,
    id,
    minutes: Math.max(1, Math.ceil(total / 60)),
    items: its,
    subjects: [{ id: seg, name, budgetSeconds: total + EXTEND_RESERVE_SECONDS, topics }],
  };
}

/**
 * A Repeatly run plan; explain placeholders are replaced by `resolve(statId)` (bank lesson or offline lesson), calc
 * variant placeholders by `variant(taskId)` (a bank task) or else by the task itself.
 */
export function planRepeatly(
  session: Session,
  day: string,
  resolve: (statId: string) => Task,
  variant: (taskId: string) => Task | null = () => null,
): { plan: SessionPlan; tasks: Task[] } {
  const extra: Task[] = [];
  const items = (session.items ?? []).map((it) => {
    if (it.task.startsWith(VARIANT_PLACEHOLDER)) {
      const of = it.task.slice(VARIANT_PLACEHOLDER.length);
      const v = variant(of);
      return v ? { ...it, task: v.id, estSeconds: v.estSeconds, type: v.type, level: v.level } : { ...it, task: of };
    }
    if (!it.task.startsWith(EXPLAIN_PLACEHOLDER)) return { ...it };
    const t = resolve(it.task.slice(EXPLAIN_PLACEHOLDER.length));
    extra.push(t);
    return { ...it, task: t.id, estSeconds: t.estSeconds, type: t.type, level: t.level };
  });
  return { plan: segmentPlan("repeatly", day, runId(session.id, day), session.title ?? "Repeatly", items), tasks: extra };
}

// ---- TO-DO sources ---------------------------------------------------------------------------------------------

/** Run id → {completed, plan} from the log (last session_start wins). */
export function sessionRuns(events: readonly AnyEvent[]): Map<string, { plan: SessionPlan; completed: boolean; ended: boolean }> {
  const out = new Map<string, { plan: SessionPlan; completed: boolean; ended: boolean }>();
  for (const e of events) {
    if (e.ev === "session_start") out.set(e.session, { plan: e.plan, completed: out.get(e.session)?.completed ?? false, ended: false });
    else if (e.ev === "session_end") {
      const r = out.get(e.session);
      if (r) {
        r.ended = true;
        r.completed ||= e.completed;
      }
    }
  }
  return out;
}

export interface ExtraTodoInput {
  events: readonly AnyEvent[];
  /** Stored Repeatly / Focus sessions. */
  sessions: readonly Session[];
  /** Test-Prep plans of a day (one per exam with a scope). */
  testPrep?: (day: string) => readonly TestPrepPlan[];
  /** Minutes of a Focus run (planFocus(...).minutes); default from the item count. */
  focusMinutes?: (session: Session, day: string) => number;
  today: string;
}

export function extraTodoSources(input: ExtraTodoInput): TodoSources {
  const runs = sessionRuns(input.events);
  const entry = (kind: SessionKind, id: string, title: string, minutes: number, day: string): TodoEntry => {
    const r = runs.get(id);
    return { id, kind, title, minutes: r ? r.plan.minutes : minutes, day, done: !!r?.completed, sessionId: id };
  };
  const stored = (kind: SessionKind, day: string, minutes: (s: Session) => number) =>
    input.sessions
      .filter((s) => s.kind === kind && sessionDays(s, input.today).includes(day))
      .map((s) => entry(kind, runId(s.id, day), kind === "repeatly" ? "Repeatly" : `Focus - ${s.title ?? "Focus"}`, minutes(s), day));
  return {
    testprep: (day) =>
      (input.testPrep?.(day) ?? [])
        .filter((p) => p.plan || runs.has(p.sessionId))
        .map((p) => entry("testprep", p.sessionId, p.title, p.plan?.minutes ?? 0, day)),
    repeatly: (day) => stored("repeatly", day, (s) => Math.max(1, Math.ceil((s.items ?? []).reduce((a, it) => a + it.estSeconds, 0) / 60))),
    focus: (day) => stored("focus", day, (s) => input.focusMinutes?.(s, day) ?? Math.max(1, Math.min(FOCUS_MAX_MINUTES, s.statIds.length * 2))),
  };
}
