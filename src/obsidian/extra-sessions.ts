// Phase 4 sessions in Obsidian (plan §6.2–6.4): Test-Prep plans per exam, Repeatly / Focus session files
// (<data>/sessions/<id>.json), the TO-DO sources for Home, and turning a run id into a plan + tasks for the runner.
// `plugin.loop.extras`; `createFocus` is the API the Phase 5 agent tool create_focus calls.

import { addDays } from "../core/clock";
import { liveScope, type EventRecord } from "../core/events";
import type { Session, SessionKind, SessionPlan } from "../core/model/session";
import type { Task } from "../core/model/task";
import { SECRET_IDS } from "../core/secrets";
import type { TodoSources } from "../core/session/calendar";
import {
  SessionStore,
  bankExplain,
  buildFocus,
  buildPackFocus,
  buildRepeatly,
  calcVariant,
  explainSource,
  extraTodoSources,
  offlineExplainTask,
  parseRunId,
  planFocus,
  planRepeatly,
  sessionDays,
  sessionRuns,
  type FocusRequest,
} from "../core/session/extras";
import { dailyInput } from "../core/session/loop";
import type { RepeatlyOffer } from "../core/session/results";
import { eventSlug, parseTestPrepId, planTestPrep, type TestPrepPlan } from "../core/session/testprep";
import { flaggedTasks } from "../core/tasks/bank";
import { emptyPrepSessions } from "../core/trophies";
import type { LoopContext, LoopHost } from "./loop";
import { tr } from "../core/i18n";

export interface ExtraRun {
  kind: SessionKind;
  plan: SessionPlan;
  /** Tasks not in the bank (offline lessons). */
  extraTasks: Task[];
  title: string;
}

export class ExtraSessions {
  readonly store: SessionStore;

  constructor(
    private readonly p: LoopHost,
    private readonly now: () => Date,
  ) {
    this.store = new SessionStore(p.data.storage);
  }

  private async exams(): Promise<EventRecord[]> {
    try {
      return (await this.p.events.list()).filter((e) => e.type === "exam" && (e.scope?.length ?? 0) > 0);
    } catch (e) {
      console.warn("[studied-u] event notes unreadable", e);
      return [];
    }
  }

  /** Test-Prep plans of `day`, one per future exam with a scope (plan null = not in the window). */
  testPreps(day: string, ctx: LoopContext, exams: readonly EventRecord[]): TestPrepPlan[] {
    const input = dailyInput(day, ctx);
    const known = new Set(ctx.stats.map((s) => s.id));
    const names = new Map((ctx.subjects ?? []).map((s) => [s.id, s.name]));
    const runs = sessionRuns(ctx.events);
    return exams
      .filter((e) => e.date > day)
      .map((e) => {
        const started = [...runs.values()].some((r) => r.plan.kind === "testprep" && r.plan.event === e.path && r.plan.day < day);
        return planTestPrep({
          day,
          exam: { id: e.id, date: e.date, scope: liveScope(e.scope ?? [], known), path: e.path, ...(e.subject ? { subject: e.subject } : {}) },
          stats: input.stats,
          tasks: ctx.tasks,
          settings: ctx.shared,
          subjectName: (e.subject && names.get(e.subject)) || e.subject || e.title,
          started,
          lastShown: input.lastShown,
          flagged: input.flagged,
          at: input.at,
        });
      });
  }

  private allTasks(ctx: LoopContext): Task[] {
    return Object.values(ctx.tasks).flat();
  }

  private focusPlan(s: Session, day: string, ctx: LoopContext): SessionPlan {
    const input = dailyInput(day, ctx);
    return planFocus({ session: s, day, stats: input.stats, tasks: this.allTasks(ctx), now: input.at!, levels: ctx.shared.taskLevels, lastShown: input.lastShown, flagged: input.flagged, repeatDays: ctx.shared.taskRepeatDays });
  }

  /** Logs today's empty Test-Preps once (trophies, emptyPrepSessions). */
  async noteEmptyPreps(ctx: LoopContext): Promise<void> {
    for (const session of emptyPrepSessions(this.testPreps(ctx.today, ctx, await this.exams()), ctx.events, ctx.today)) await this.p.data.log.append({ ev: "prep_empty", session });
  }

  /** TO-DO sources for Home (today + tomorrow). */
  async todoSources(ctx: LoopContext): Promise<TodoSources> {
    const [exams, sessions] = await Promise.all([this.exams(), this.store.list()]);
    const cache = new Map<string, TestPrepPlan[]>();
    return extraTodoSources({
      events: ctx.events,
      sessions,
      today: ctx.today,
      testPrep: (day) => {
        if (!cache.has(day)) cache.set(day, this.testPreps(day, ctx, exams));
        return cache.get(day)!;
      },
      focusMinutes: (s, day) => this.focusPlan(s, day, ctx).minutes,
    });
  }

  /** Plan + extra tasks of a Test-Prep / Repeatly / Focus run id for the runner. Throws a readable error. */
  async planRun(id: string, ctx: LoopContext): Promise<ExtraRun> {
    const tp = parseTestPrepId(id);
    if (tp) {
      const exam = (await this.exams()).find((e) => eventSlug(e.id) === tp.slug);
      if (!exam) throw new Error("The exam of this Test-Prep no longer exists or has no scope.");
      const p = this.testPreps(tp.day, ctx, [exam])[0];
      if (!p) throw new Error("This exam is already over.");
      if (!p.plan?.items.length) throw new Error("Nothing to practise for this exam today: link flashcards or quizzes to the scope's stats (or add an AI key).");
      return { kind: "testprep", plan: p.plan, extraTasks: [], title: p.title };
    }
    const run = parseRunId(id);
    const s = run ? await this.store.get(run.session) : null;
    if (!run || !s) throw new Error(`Unknown session “${id}”.`);
    if (!sessionDays(s, ctx.today).includes(run.day)) throw new Error("This session is not planned for that day.");
    if (s.kind === "focus") {
      const plan = this.focusPlan(s, run.day, ctx);
      if (!plan.items.length)
        throw new Error(s.pack ? "This pack has no tasks to practise: it is imported on your main device, or its tasks were flagged." : "No tasks for these stats yet: link flashcards or quizzes to them (or add an AI key).");
      return { kind: "focus", plan, extraTasks: [], title: "Focus" };
    }
    const tasks = this.allTasks(ctx);
    const flagged = flaggedTasks(ctx.events);
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const { plan, tasks: extra } = planRepeatly(
      s,
      run.day,
      (statId) => bankExplain(statId, tasks, flagged) ?? this.offlineLesson(statId, ctx),
      (taskId) => {
        const of = byId.get(taskId);
        return of ? calcVariant(of, tasks, { now: this.now(), flagged }) : null;
      },
    );
    return { kind: "repeatly", plan, extraTasks: extra, title: "Repeatly" };
  }

  /** Offline mini lesson of a stat from its note (anchored block + the bullets after it). */
  offlineLesson(statId: string, ctx: LoopContext): Task {
    const stat = ctx.stats.find((x) => x.id === statId);
    const blocks = stat ? this.p.scanner.notes.get(stat.file)?.blocks : undefined;
    const src = stat && blocks ? explainSource(stat.file, blocks, stat.anchor) : null;
    return offlineExplainTask({ id: statId, text: stat?.text ?? statId }, src);
  }

  /** Results screen: "Repeatly today / tomorrow / no". Writes sessions/<id>.json; queues AI lessons and calc variants with a key. */
  async offerRepeatly(offer: RepeatlyOffer, choice: "today" | "tomorrow" | "no", ctx: LoopContext): Promise<string> {
    if (choice === "no") return tr("No Repeatly. The skipped stats come back in your Dailys.");
    const day = choice === "today" ? ctx.today : addDays(ctx.today, 1);
    const tasks = this.allTasks(ctx);
    const flagged = flaggedTasks(ctx.events);
    const s = buildRepeatly({ offer, day, tasks, now: this.now(), flagged });
    await this.store.put(s);
    if (this.p.settings.isMainDevice && (this.p.data.secrets.get(SECRET_IDS.deepseek) || this.p.data.secrets.get(SECRET_IDS.gemini))) {
      for (const id of s.statIds) void this.p.stats.tasks.queueExplain(id).catch((e: unknown) => console.warn("[studied-u] queueing a lesson failed", e));
      // A calculation answered wrongly comes back with other numbers: generate a checked variant if the bank has none.
      for (const w of offer.tasks.filter((x) => x.reason === "wrong")) {
        const of = tasks.find((t) => t.id === w.task);
        if (of && !calcVariant(of, tasks, { now: this.now(), flagged })) void this.p.stats.tasks.queueCalcVariant(of)?.catch((e: unknown) => console.warn("[studied-u] queueing a calc variant failed", e));
      }
    }
    const n = s.statIds.length;
    return tr("Repeatly added to {0} TO-DO’s ({n} stat).|Repeatly added to {0} TO-DO’s ({n} stats).", { "0": choice === "today" ? tr("today’s") : tr("tomorrow’s"), n });
  }

  /** "Practise pack" (plan §15.4): a Focus session file for today with only that pack's tasks. Returns it. */
  async createPackFocus(folder: string, title: string, ctx: LoopContext): Promise<Session> {
    const s = buildPackFocus({ folder, title, tasks: this.allTasks(ctx), today: ctx.today, now: this.now() });
    await this.store.put(s);
    return s;
  }

  /** Creates a Focus session file (Stats "Focus on this", Phase 5 agent tool create_focus). Returns it. */
  async createFocus(req: Omit<FocusRequest, "today" | "now">, ctx: LoopContext): Promise<Session> {
    const known = new Set(ctx.stats.map((s) => s.id));
    const s = buildFocus({ ...req, statIds: req.statIds.filter((id) => known.has(id)), today: ctx.today, now: this.now() });
    await this.store.put(s);
    return s;
  }

}
