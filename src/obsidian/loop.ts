// The Daily loop in Obsidian (plan §12 Phase 2): reads stats.json, the merged log, the task bank and the SR seeds,
// keeps the FSRS replay snapshot in a per-device cache file, imports flashcards + label quizzes as bank tasks, plans
// the Daily (core/session/loop.ts) and builds the Home sidebar (TO-DO's, streak, mini calendar).
// Everything reads `plugin.*` lazily (a data-folder change rebuilds plugin.data / plugin.stats).

import { createChangeNotifier } from "../core/notifier";
import { normalizePath, type App } from "obsidian";
import type { Card as FsrsCard } from "ts-fsrs";
import type { AiLayer } from "../ai/create";
import { addDays, studyDay, type Clock } from "../core/clock";
import { replayLog, snapshotFromJson, snapshotToJson, statSeeds, type ReplaySnapshot, type ReplaySnapshotJson } from "../core/fsrs/model";
import { cardKeys, srToFsrs, toImportedCards, type ImportedCard } from "../core/import/cards";
import type { DeviceLogEvent, TopicOverrideEvent } from "../core/model/log";
import type { SessionPlan } from "../core/model/session";
import type { DeviceSettings, SharedSettings } from "../core/model/settings";
import type { Task } from "../core/model/task";
import { PODCAST_AUDIO_DIR } from "../core/podcast/build";
import { insertPodcast, podcastsWanted } from "../core/podcast/plan";
import { SECRET_IDS } from "../core/secrets";
import { dayRecords, firstActiveDay, streak, todoList, type DayRecord } from "../core/session/calendar";
import { planDay, weakStats, type LoopData } from "../core/session/loop";
import type { DailyPlan } from "../core/session/planner";
import type { StatsPipeline } from "../core/stats/pipeline";
import { readMergedLog } from "../core/storage/log";
import { TaskBank, flaggedTasks, lastShown } from "../core/tasks/bank";
import { quizLinksFromCards, syncImportedTasks } from "../core/tasks/imported";
import type { TaskService } from "../core/tasks/service";
import type { SidebarVM } from "../ui/vm/home";
import type { DataLayer } from "./data";
import { monthVM, streakVM, todoDaysVM, upcomingVM } from "./home-vm";
import { packsByExam } from "../core/session/extras";
import type { VaultScanner } from "./scanner";
import type { EventNotes } from "./events";
import { eventIdsByDay, examDays, upcomingEvents } from "../core/events";
import { ExtraSessions } from "./extra-sessions";
import { JOURNAL_FOLDER, activeFocus, parseJournal, recentJournalFiles, type JournalEntry } from "../core/reflection";

/** What the loop needs from the plugin (StudiedUPlugin satisfies it). */
export interface LoopHost {
  app: App;
  settings: DeviceSettings;
  data: DataLayer;
  scanner: VaultScanner;
  stats: StatsPipeline & { tasks: TaskService };
  ai: AiLayer;
  /** Real time, or the debug "pretend today is" day (core/clock.ts pretendNow). */
  clock: Clock;
  manifest: { id: string; dir?: string };
  /** Event notes (Upcoming + exam squares of the mini calendar). */
  events: EventNotes;
  /** Trophy rules → trophies.json + toast (src/obsidian/reflection.ts). */
  trophies: { sync(ctx?: LoopContext): Promise<unknown> };
}

/** Per-device cache file (plugin folder in .obsidian, never synced). */
interface CacheFile {
  version: 1;
  /** Merged-log replay with SR seeds (core/fsrs/model.ts). */
  fsrs: ReplaySnapshotJson | null;
  /** Study day whose generate_tasks requests were queued (first open of the day). */
  generatedFor: string | null;
}

export interface LoopContext extends LoopData {
  today: string;
  events: DeviceLogEvent[];
  records: Map<string, DayRecord>;
  /** Stat id → SR seed (weakest linked card). */
  seeds: Map<string, FsrsCard>;
}

/** Newest Wrap-Up notes; a focus reaches back one week, so a few are enough. */
const RECENT_JOURNALS = 3;

/** Diagnostics for CDP checks (`plugin.loop.debug`). */
export interface LoopDebug {
  /** The first replay after load (shows whether the per-device cache was used). */
  firstReplay: LoopDebug["replay"];
  replay: { resumed: boolean; fromCache: boolean; count: number; ms: number } | null;
  imported: { at: string; subjects: Record<string, { added: number; updated: number; unchanged: number; invalid: number }>; quizzes: number; quizLinks: Record<string, string[]> } | null;
  generate: { day: string; queued: number; skipped: string | null } | null;
}

/** Card key → weakest SR seed of the scanned notes (FSRS start state of the linked stats). */
export function srSeeds(scanner: VaultScanner, dayStart: string): Map<string, FsrsCard | null> {
  const seeds = new Map<string, FsrsCard | null>();
  for (const [path, note] of scanner.notes) {
    if (!note.cards.length) continue;
    const keys = cardKeys(path, note.cards);
    note.cards.forEach((card, i) => {
      const states = card.schedules.map((s) => srToFsrs(s, { dayStart }));
      seeds.set(keys[i]!, states.length ? states.reduce((a, b) => (b.stability < a.stability ? b : a)) : null);
    });
  }
  return seeds;
}

export class StudyLoop {
  readonly debug: LoopDebug = { firstReplay: null, replay: null, imported: null, generate: null };
  private snapshot: ReplaySnapshot | null = null;
  private cache: CacheFile | null = null;
  private importTimer: number | null = null;

  /** "The loop's data changed" (log / task bank / settings): Home reloads (debounced). */
  readonly changes = createChangeNotifier(400);

  /** Set by the plugin: picks up Wrap-Up focus answers that still wait for their job (src/obsidian/reflection.ts). */
  sweepFocus?: (ctx: LoopContext) => Promise<void>;

  /** Test-Prep / Repeatly / Focus (src/obsidian/extra-sessions.ts). */
  readonly extras: ExtraSessions;

  constructor(private readonly p: LoopHost) {
    this.extras = new ExtraSessions(p, () => this.now());
  }

  now(): Date {
    return this.p.clock.now();
  }

  today(shared: SharedSettings): string {
    return studyDay(this.now(), shared.dayStart);
  }

  // ---- per-device cache ---------------------------------------------------------------------------------------

  private cachePath(): string {
    const dir = this.p.manifest.dir ?? `${this.p.app.vault.configDir}/plugins/${this.p.manifest.id}`;
    return normalizePath(`${dir}/cache.json`);
  }

  private async loadCache(): Promise<CacheFile> {
    if (this.cache) return this.cache;
    let c: CacheFile = { version: 1, fsrs: null, generatedFor: null };
    try {
      const a = this.p.app.vault.adapter;
      if (await a.exists(this.cachePath())) {
        const j = JSON.parse(await a.read(this.cachePath())) as Partial<CacheFile>;
        if (j.version === 1) c = { version: 1, fsrs: j.fsrs ?? null, generatedFor: j.generatedFor ?? null };
      }
    } catch (e) {
      console.warn("[studied-u] cache unreadable, replaying the whole log", e);
    }
    this.cache = c;
    return c;
  }

  private async saveCache(): Promise<void> {
    if (!this.cache) return;
    try {
      await this.p.app.vault.adapter.write(this.cachePath(), JSON.stringify(this.cache));
    } catch (e) {
      console.warn("[studied-u] writing the cache failed", e);
    }
  }

  /** Forgets the snapshot (e.g. the data folder changed); the next replay starts from scratch. */
  async resetCache(): Promise<void> {
    this.snapshot = null;
    this.cache = { version: 1, fsrs: null, generatedFor: null };
    await this.saveCache();
    this.changes.trigger();
  }

  // ---- memory model ---------------------------------------------------------------------------------------------

  /** Seeds of the linked cards (stats.json cardLinks × SR schedules of the scanned notes). */
  seeds(shared: SharedSettings): Map<string, FsrsCard> {
    return statSeeds(this.p.stats.stats.cardLinks, srSeeds(this.p.scanner, shared.dayStart));
  }

  /** Replay of the merged log, resumed from the in-memory or cached snapshot when the log only grew. */
  async replay(events: readonly DeviceLogEvent[], seeds: ReadonlyMap<string, FsrsCard>): Promise<ReplaySnapshot> {
    const cache = await this.loadCache();
    let fromCache = false;
    let from = this.snapshot;
    if (!from && cache.fsrs) {
      try {
        from = snapshotFromJson(cache.fsrs);
        fromCache = true;
      } catch {
        from = null;
      }
    }
    const t0 = performance.now();
    const snap = replayLog(events, { seeds, from });
    this.debug.replay = { resumed: snap.resumed, fromCache: fromCache && snap.resumed, count: snap.count, ms: Math.round((performance.now() - t0) * 10) / 10 };
    this.debug.firstReplay ??= this.debug.replay;
    this.snapshot = snap;
    const old = cache.fsrs;
    if (!old || old.count !== snap.count || old.hash !== snap.hash || old.seedKey !== snap.seedKey) {
      cache.fsrs = snapshotToJson(snap);
      await this.saveCache();
    }
    return snap;
  }

  // ---- data -----------------------------------------------------------------------------------------------------

  private async recentJournals(): Promise<JournalEntry[]> {
    const { storage } = this.p.data;
    const out: JournalEntry[] = [];
    for (const f of recentJournalFiles((await storage.list(JOURNAL_FOLDER)).files, RECENT_JOURNALS)) {
      const entry = parseJournal(await storage.readText(f)); // a hand-broken note just doesn't count
      if (entry) out.push(entry);
    }
    return out;
  }

  async context(): Promise<LoopContext> {
    const shared = await this.p.data.loadShared();
    const stats = await this.p.stats.stats.all();
    const events = (await readMergedLog(this.p.data.storage)).events;
    const seeds = this.seeds(shared);
    const snapshot = await this.replay(events, seeds);
    const index = this.p.scanner.subjectIndex();
    const subjectIds = new Set<string>(stats.map((s) => s.subject).filter((s): s is string => !!s));
    const bank = new TaskBank(this.p.data.storage, this.p.data.deviceId);
    for (const s of await bank.subjects()) subjectIds.add(s);
    const tasks: Record<string, Task[]> = {};
    for (const s of [...subjectIds].sort()) tasks[s] = (await bank.load(s)).tasks;
    const overrides = events.filter((e): e is TopicOverrideEvent & { device: string } => e.ev === "topic_override");
    let assignments = {};
    try {
      assignments = await this.p.stats.effectiveTopics(overrides);
    } catch (e) {
      console.warn("[studied-u] topics unreadable", e);
    }
    const journals = await this.recentJournals().catch((e: unknown) => (console.warn("[studied-u] journal unreadable", e), []));
    return {
      today: this.today(shared),
      shared,
      stats,
      events,
      snapshot,
      seeds,
      tasks,
      assignments,
      subjects: (index?.subjects ?? []).map((s) => ({ id: s.id, name: s.name })),
      records: dayRecords(events),
      focusFor: (day) => activeFocus(journals, day),
    };
  }

  plan(day: string, ctx: LoopContext, sessionId?: string): DailyPlan {
    return planDay(day, ctx, sessionId);
  }

  // ---- Home sidebar ---------------------------------------------------------------------------------------------

  /**
   * TO-DO's (today's / tomorrow's Daily with its planned minutes, Test-Prep / Repeatly / Focus, Wrap-Up weekday), streak, mini calendar (same
   * colors as the Calendar page, exams included), Upcoming (event notes from today on).
   */
  async sidebar(): Promise<Pick<SidebarVM, "todos" | "streak" | "miniCalendar" | "upcoming">> {
    const [ctx, events] = await Promise.all([this.context(), this.p.events.list().catch((e: unknown) => (console.warn("[studied-u] event notes unreadable", e), []))]);
    const tomorrow = addDays(ctx.today, 1);
    const todayPlan = this.plan(ctx.today, ctx);
    const tomorrowPlan = this.plan(tomorrow, ctx);
    const sources = await this.extras.todoSources(ctx).catch((e: unknown) => (console.warn("[studied-u] Test-Prep/Repeatly/Focus unavailable", e), undefined));
    const prepGen = sources ? [ctx.today, tomorrow].flatMap((d) => this.extras.testPreps(d, ctx, events.filter((e) => e.type === "exam" && (e.scope?.length ?? 0) > 0)).flatMap((x) => x.generate)) : [];
    void this.p.trophies.sync(ctx).catch((e: unknown) => console.warn("[studied-u] trophy check failed", e));
    void this.sweepFocus?.(ctx).catch((e: unknown) => console.warn("[studied-u] Wrap-Up focus check failed", e));
    void this.generateAhead(ctx, [todayPlan, tomorrowPlan, { generate: prepGen }], todayPlan.plan).catch((e: unknown) => console.warn("[studied-u] queueing task generation failed", e));
    const todos = todoList({
      today: ctx.today,
      events: ctx.events,
      settings: { dailyMinutes: ctx.shared.dailyMinutes, wrapUpWeekday: ctx.shared.wrapUpWeekday },
      plans: { [ctx.today]: todayPlan.plan, [tomorrow]: tomorrowPlan.plan },
      ...(sources ? { sources } : {}),
    });
    return {
      todos: todoDaysVM(todos),
      streak: streakVM(streak(ctx.records, ctx.today)),
      miniCalendar: monthVM(ctx.today, ctx.records, firstActiveDay(ctx.events), examDays(events), { eventIds: eventIdsByDay(events) }),
      upcoming: upcomingVM(upcomingEvents(events, this.now(), { limit: 5 }), packsByExam(Object.values(ctx.tasks).flat(), flaggedTasks(ctx.events))),
    };
  }

  private hasAiKey(): boolean {
    return !!(this.p.data.secrets.get(SECRET_IDS.deepseek) || this.p.data.secrets.get(SECRET_IDS.gemini));
  }

  /**
   * First open of the study day (main device): queue generate_tasks for the stats of today's and tomorrow's plan
   * that have no task at their level, and podcasts for today's weak stats. Without an AI key nothing is queued; the
   * Daily runs on imported tasks.
   */
  async generateAhead(ctx: LoopContext, plans: readonly Pick<DailyPlan, "generate">[], today: Pick<SessionPlan, "items">): Promise<void> {
    if (!this.p.settings.isMainDevice) return;
    const day = ctx.today;
    const cache = await this.loadCache();
    if (cache.generatedFor === day) return;
    const requests = plans.flatMap((p) => p.generate);
    if (!this.hasAiKey()) {
      this.debug.generate = { day, queued: 0, skipped: requests.length ? `no AI key (${requests.length} stat levels without a task)` : null };
      return;
    }
    const jobs = requests.length ? await this.p.stats.tasks.queueGenerate(requests) : [];
    this.debug.generate = { day, queued: jobs.length, skipped: null };
    cache.generatedFor = day;
    await this.saveCache();
    await this.queuePodcasts(ctx, today);
  }

  /** Podcasts for the weak stats of a plan; they arrive in the background and join the next session that opens. */
  async queuePodcasts(ctx: LoopContext, plan: Pick<SessionPlan, "items">): Promise<string[]> {
    const { tasks } = this.p.stats;
    if (!tasks.canPodcast()) return [];
    const stats = podcastsWanted(plan, Object.values(ctx.tasks).flat(), weakStats(ctx.today, ctx));
    for (const id of stats) await tasks.queuePodcast(id);
    return stats;
  }

  /** A plan about to start, with today's podcast if one fits. */
  async withPodcast(plan: SessionPlan, ctx: LoopContext): Promise<SessionPlan> {
    const audio = new Set((await this.p.data.storage.list(PODCAST_AUDIO_DIR)).files);
    return insertPodcast(plan, {
      tasks: Object.values(ctx.tasks).flat(),
      weak: weakStats(ctx.today, ctx),
      now: this.now(),
      lastShown: lastShown(ctx.events),
      flagged: flaggedTasks(ctx.events),
      hasAudio: (path) => audio.has(path),
    });
  }

  /** Stats accepted in a note: a note batch of AI tasks (main device, only with a key). */
  async generateForNote(file: string): Promise<void> {
    if (!this.p.settings.isMainDevice || !this.hasAiKey()) return;
    await this.p.stats.tasks.queueGenerateForNote(file);
  }

  // ---- imported tasks -------------------------------------------------------------------------------------------

  /** Debounced importImported (after scans and accepts). */
  scheduleImport(ms = 2000): void {
    if (this.importTimer !== null) window.clearTimeout(this.importTimer);
    this.importTimer = window.setTimeout(() => {
      this.importTimer = null;
      void this.importTasks().catch((e: unknown) => console.error("[studied-u] importing flashcards/quizzes failed", e));
    }, ms);
  }

  /**
   * Flashcards and label quizzes → bank tasks of this device (main device only, one writer for imported tasks).
   * Stat ids from stats.json cardLinks; a quiz gets the stats of the cards that embed it.
   */
  async importTasks(): Promise<LoopDebug["imported"]> {
    if (!this.p.settings.isMainDevice) return null;
    const index = this.p.scanner.subjectIndex();
    if (!index) return null;
    await this.p.stats.refresh();
    const cards: ImportedCard[] = [];
    for (const [path, note] of this.p.scanner.notes) if (note.cards.length) cards.push(...toImportedCards(path, note.cards));
    const { app } = this.p;
    const resolve = (link: string, from: string) => app.metadataCache.getFirstLinkpathDest(link, from)?.path ?? (app.vault.getAbstractFileByPath(normalizePath(link)) ? normalizePath(link) : null);
    const cardLinks = this.p.stats.stats.cardLinks;
    const quizSubject = new Map<string, string | null>();
    const quizzes: { path: string; html: string }[] = [];
    for (const c of cards) {
      if (!c.quizEmbed) continue;
      const path = resolve(c.quizEmbed, c.file);
      if (!path || quizSubject.has(path)) continue;
      const cls = index.classify(c.file);
      quizSubject.set(path, cls.kind === "subject" ? cls.subject : null);
      try {
        quizzes.push({ path, html: await app.vault.adapter.read(path) });
      } catch (e) {
        console.warn(`[studied-u] quiz ${path} unreadable`, e);
      }
    }
    const quizLinks = quizLinksFromCards(cards, cardLinks, resolve);
    const subjectOf = (path: string) => {
      if (quizSubject.has(path)) return quizSubject.get(path) ?? null;
      const cls = index.classify(path);
      return cls.kind === "subject" ? cls.subject : null;
    };
    const res = await syncImportedTasks(new TaskBank(this.p.data.storage, this.p.data.deviceId), { cards, quizzes, cardLinks, quizLinks, subjectOf });
    const subjects: NonNullable<LoopDebug["imported"]>["subjects"] = {};
    for (const [s, r] of res) subjects[s] = { added: r.added.length, updated: r.updated.length, unchanged: r.unchanged, invalid: r.invalid.length };
    this.debug.imported = { at: new Date().toISOString(), subjects, quizzes: quizzes.length, quizLinks };
    return this.debug.imported;
  }
}

