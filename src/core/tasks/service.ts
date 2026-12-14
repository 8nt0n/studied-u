// Glue for tasks: selection over the merged bank + log, and the generate_tasks / generate_calc / explain / podcast job
// handlers that run on the stats pipeline's JobQueue (PipelineOptions.extraHandlers). Pure core: storage, router and
// lookups are passed in.

import type { AIRouter } from "../ai/router";
import { CALC_KINDS, CALC_LEVELS, calcFamily, isCalcSubject, runGenerateCalc } from "../calc/generate";
import { type Clock, isoTimestamp, systemClock } from "../clock";
import type { JobHandler, JobQueue, JobRecord } from "../jobs/queue";
import type { DeviceLogEvent, LogEvent } from "../model/log";
import type { AtomicStat } from "../model/stat";
import type { Task, TaskLevel } from "../model/task";
import { recordPodcast, type PodcastStudio } from "../podcast/build";
import { hashText } from "../scan/hash";
import { runExplain, runGenerateTasks, runPodcastScript, taskSummary, type PodcastScript, type TaskSource } from "./ai";
import { flaggedTasks, lastShown, type TaskBank } from "./bank";
import { selectTasks, type DueStat, type GenerateRequest, type LevelThresholds, type Selection } from "./select";
import { tr } from "../i18n";

export const GENERATE_JOB = "generate_tasks";
export const CALC_JOB = "generate_calc";
export const EXPLAIN_JOB = "explain";
export const PODCAST_JOB = "podcast";

export interface TaskServiceOptions {
  bank: TaskBank;
  router: Pick<AIRouter, "generateJSON">;
  queue: () => Pick<JobQueue, "enqueue">;
  stat: (id: string) => AtomicStat | undefined;
  /** Active stats of a note (for per-note batches). */
  statsOfFile?: (file: string) => readonly AtomicStat[];
  /** Current source block of a stat (scanner, by anchor). */
  source: (stat: AtomicStat) => TaskSource | null;
  /** Display name of a subject for prompts (default: the id). */
  subjectName?: (subjectId: string) => string;
  /** Teacher profile text of a subject (core/exams/profile.ts), null when there is none. */
  teacherProfile?: (subjectId: string) => Promise<string | null>;
  /** Subjects whose method and formula stats get `calc` tasks (default: core/calc isCalcSubject, Mathe). */
  isCalcSubject?: (subjectId: string) => boolean;
  /** The student's known mistakes in a subject (texts of its skill stats), for generate_calc. */
  knownTraps?: (subjectId: string) => readonly string[];
  /** Voices and audio storage for podcasts; without it none are made. */
  studio?: PodcastStudio;
  clock?: Clock;
}

interface GeneratePayload {
  subject: string;
  stats: { id: string; levels: TaskLevel[] }[];
  /** generate_calc only: a Repeatly variant of this calc task (same family, other numbers). */
  variantOf?: string;
}

export class TaskService {
  private readonly clock: Clock;
  /** Scripts whose speech failed: a retry only repeats the speech. */
  private readonly scripts = new Map<string, PodcastScript>();

  constructor(private readonly o: TaskServiceOptions) {
    this.clock = o.clock ?? systemClock;
  }

  handlers(): Record<string, JobHandler> {
    return {
      [GENERATE_JOB]: (j) => this.runGenerate(j),
      [CALC_JOB]: (j) => this.runCalc(j),
      [EXPLAIN_JOB]: (j) => this.runExplainJob(j),
      [PODCAST_JOB]: (j) => this.runPodcastJob(j),
    };
  }

  /**
   * Queues generation (grouped by the stats' subjects). Requests of one stat are merged. In a calculation subject the
   * levels 1–2 of method and formula stats go to generate_calc (plan §15.6), unless `calc` is false (its fallback).
   */
  async queueGenerate(
    requests: readonly (GenerateRequest | { statId: string; levels: readonly TaskLevel[] })[],
    bulk = false,
    o: { calc?: boolean } = {},
  ): Promise<JobRecord[]> {
    const bySubject = new Map<string, Map<string, Set<TaskLevel>>>();
    for (const r of requests) {
      const s = this.o.stat(r.statId);
      if (!s?.subject || s.status === "orphaned" || s.status === "archived") continue;
      const m = bySubject.get(s.subject) ?? new Map<string, Set<TaskLevel>>();
      const set = m.get(s.id) ?? new Set<TaskLevel>();
      for (const l of "level" in r ? [r.level] : r.levels) set.add(l);
      m.set(s.id, set);
      bySubject.set(s.subject, m);
    }
    const out: JobRecord[] = [];
    const calcSubject = this.o.isCalcSubject ?? isCalcSubject;
    for (const [subject, m] of bySubject) {
      const plain: { id: string; levels: TaskLevel[] }[] = [];
      const calc: { id: string; levels: TaskLevel[] }[] = [];
      const calcHere = o.calc !== false && calcSubject(subject);
      for (const [id, l] of [...m].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const levels = [...l].sort();
        const toCalc = calcHere && CALC_KINDS.has(this.o.stat(id)!.kind) ? levels.filter((x) => CALC_LEVELS.includes(x)) : [];
        const rest = levels.filter((x) => !toCalc.includes(x));
        if (toCalc.length) calc.push({ id, levels: toCalc });
        if (rest.length) plain.push({ id, levels: rest });
      }
      for (const [kind, stats] of [
        [GENERATE_JOB, plain],
        [CALC_JOB, calc],
      ] as const) {
        if (!stats.length) continue;
        const payload: GeneratePayload = { subject, stats };
        const what = kind === CALC_JOB ? tr("Calculations") : tr("Tasks");
        out.push(
          await this.o.queue().enqueue({
            kind,
            key: `${kind}:${subject}:${hashText(stats.map((s) => `${s.id}:${s.levels.join("")}`).join(","))}`,
            label: tr("{what} for {n} stat ({3})|{what} for {n} stats ({3})", { what, n: stats.length, "3": this.name(subject) }),
            payload: payload as unknown as Record<string, unknown>,
            bulk,
          }),
        );
      }
    }
    return out;
  }

  /** A note batch: a few tasks across all levels for every active stat of the note (stat accepted, §4.3). */
  queueGenerateForNote(file: string, bulk = false): Promise<JobRecord[]> {
    const stats = (this.o.statsOfFile?.(file) ?? []).filter((s) => s.status === "active" || s.status === "check");
    return this.queueGenerate(
      stats.map((s) => ({ statId: s.id, levels: [0, 1, 2] as TaskLevel[] })),
      bulk,
    );
  }

  /** Repeatly after a wrong calculation (plan §15.6 source 4): the same task with other numbers, checked like any other. */
  queueCalcVariant(task: Task): Promise<JobRecord> | null {
    const s = task.type === "calc" ? this.o.stat(task.statIds[0]) : undefined;
    if (!s?.subject || s.status === "orphaned" || s.status === "archived") return null;
    const payload: GeneratePayload = { subject: s.subject, stats: [{ id: s.id, levels: [task.level] }], variantOf: task.id };
    return this.o.queue().enqueue({
      kind: CALC_JOB,
      key: `${CALC_JOB}:variant:${task.id}`,
      label: tr("Calculation with other numbers ({0})", { "0": this.name(s.subject) }),
      payload: payload as unknown as Record<string, unknown>,
    });
  }

  queueExplain(statId: string): Promise<JobRecord> {
    const s = this.o.stat(statId);
    return this.o.queue().enqueue({ kind: EXPLAIN_JOB, key: `${EXPLAIN_JOB}:${statId}`, label: tr("Mini lesson: {0}", { "0": s?.text.slice(0, 40) ?? statId }), payload: { statId } });
  }

  canPodcast(): boolean {
    return !!this.o.studio?.available();
  }

  queuePodcast(statId: string): Promise<JobRecord> {
    const s = this.o.stat(statId);
    return this.o.queue().enqueue({ kind: PODCAST_JOB, key: `${PODCAST_JOB}:${statId}`, label: tr("Podcast: {0}", { "0": s?.text.slice(0, 40) ?? statId }), payload: { statId } });
  }

  /**
   * Selection over the merged bank of the subjects + the log (flags, recently shown). Stats that lacked a task at
   * their level are queued for generation unless `queueMissing` is false.
   */
  async select(
    subjects: readonly string[],
    due: readonly DueStat[],
    events: readonly (LogEvent | DeviceLogEvent)[],
    o: { levels?: LevelThresholds; repeatDays?: number; max?: number; exclude?: ReadonlySet<string>; random?: () => number; queueMissing?: boolean } = {},
  ): Promise<Selection> {
    const tasks: Task[] = [];
    for (const s of subjects) tasks.push(...(await this.o.bank.load(s)).tasks);
    const sel = selectTasks(due, tasks, { now: this.clock.now(), lastShown: lastShown(events), flagged: flaggedTasks(events), ...o });
    if (sel.generate.length && o.queueMissing !== false) await this.queueGenerate(sel.generate);
    return sel;
  }

  private name(subject: string): string {
    return this.o.subjectName?.(subject) ?? subject;
  }

  private async runGenerate(job: JobRecord): Promise<void> {
    const p = job.payload as unknown as GeneratePayload;
    const stats = p.stats.map((x) => ({ x, s: this.o.stat(x.id) })).filter((y): y is { x: GeneratePayload["stats"][number]; s: AtomicStat } => !!y.s && y.s.status !== "orphaned" && y.s.status !== "archived");
    if (!stats.length) return;
    const bank = await this.o.bank.load(p.subject);
    const ids = new Set(stats.map((y) => y.s.id));
    const existing = bank.tasks.filter((t) => t.statIds.some((id) => ids.has(id))).map(taskSummary);
    const wantsLevel2 = stats.some(({ x }) => x.levels.includes(2));
    const teacherProfile = wantsLevel2 ? ((await this.o.teacherProfile?.(p.subject)) ?? null) : null;
    const run = await runGenerateTasks(
      this.o.router,
      { subject: this.name(p.subject), stats: stats.map(({ x, s }) => ({ stat: s, source: this.o.source(s), levels: x.levels })), existing, teacherProfile },
      { created: isoTimestamp(this.clock.now()), subjectId: p.subject },
    );
    if (run.rejected.length) console.warn(`[studied-u] ${run.rejected.length} generated task(s) rejected`, run.rejected);
    if (run.skipped.length) console.warn(`[studied-u] no task for ${run.skipped.length} stat(s), source unusable?`, run.skipped);
    await this.o.bank.upsert(p.subject, run.tasks);
  }

  /** generate_calc: checked calc tasks; stat levels without one fall back to generate_tasks (plan §15.6). */
  private async runCalc(job: JobRecord): Promise<void> {
    const p = job.payload as unknown as GeneratePayload;
    const stats = p.stats.map((x) => ({ x, s: this.o.stat(x.id) })).filter((y): y is { x: GeneratePayload["stats"][number]; s: AtomicStat } => !!y.s && y.s.status !== "orphaned" && y.s.status !== "archived");
    if (!stats.length) return;
    const bank = await this.o.bank.load(p.subject);
    const of = p.variantOf ? bank.tasks.find((t) => t.id === p.variantOf) : undefined;
    if (p.variantOf && of?.type !== "calc") return;
    const ids = new Set(stats.map((y) => y.s.id));
    const existing = bank.tasks.filter((t) => t.type === "calc" && t.statIds.some((id) => ids.has(id))).map(taskSummary);
    const teacherProfile = stats.some(({ x }) => x.levels.includes(2)) ? ((await this.o.teacherProfile?.(p.subject)) ?? null) : null;
    const run = await runGenerateCalc(
      this.o.router,
      {
        subject: this.name(p.subject),
        stats: stats.map(({ x, s }) => ({ stat: s, source: this.o.source(s), levels: x.levels })),
        existing,
        traps: this.o.knownTraps?.(p.subject) ?? [],
        teacherProfile,
        ...(of?.type === "calc" ? { variantOf: of.payload } : {}),
      },
      { created: isoTimestamp(this.clock.now()), subjectId: p.subject, ...(of ? { family: calcFamily(of)! } : {}) },
    );
    if (run.rejected.length) console.warn(`[studied-u] ${run.rejected.length} generated calc task(s) failed the check`, run.rejected);
    await this.o.bank.upsert(p.subject, run.tasks);
    // A variant that failed twice: the Repeatly shows the task itself again.
    if (run.missing.length && !p.variantOf) await this.queueGenerate(run.missing, job.bulk === true, { calc: false });
  }

  private async runExplainJob(job: JobRecord): Promise<void> {
    const s = this.o.stat(String(job.payload.statId));
    if (!s?.subject) return;
    const { task } = await runExplain(this.o.router, s, this.o.source(s), { subject: this.name(s.subject), subjectId: s.subject, created: isoTimestamp(this.clock.now()) });
    await this.o.bank.upsert(s.subject, [task]);
  }

  private async runPodcastJob(job: JobRecord): Promise<void> {
    const s = this.o.stat(String(job.payload.statId));
    const studio = this.o.studio;
    if (!s?.subject || !studio || s.status === "orphaned" || s.status === "archived") return;
    // Queued a second time while the first was running: stats are planned from a snapshot of the bank.
    if ((await this.o.bank.load(s.subject)).tasks.some((t) => t.type === "podcast" && t.statIds.includes(s.id))) return;
    const script = this.scripts.get(s.id) ?? (await runPodcastScript(this.o.router, s, this.o.source(s), { subject: this.name(s.subject), subjectId: s.subject }));
    this.scripts.set(s.id, script);
    const task = await recordPodcast(studio, s.id, script, isoTimestamp(this.clock.now()));
    this.scripts.delete(s.id);
    await this.o.bank.upsert(s.subject, [task]);
  }
}
