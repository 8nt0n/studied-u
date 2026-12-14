// Wrap-Up and Trophies in Obsidian (plan §6.5, §8.4): week summary + journal note, the wrapup_focus job, trophies.json
// with the toast for a new trophy. Reads `plugin.*` lazily, like the other services.

import { addDays, isoWeek, studyDay } from "../core/clock";
import { type ScopeNode, scopeTree } from "../core/events";
import { fsrsMastery } from "../core/fsrs/model";
import type { JobHandler } from "../core/jobs/queue";
import { SECRET_IDS } from "../core/secrets";
import { WRAP_UP_ID_PREFIX, answersHash, applyFocusResult, fallbackFocusLabel, hasJournalText, jobFocusOnResave, journalPath, parseJournal, runWrapupFocus, serializeJournal, weekSummary, type JournalEntry, type WeekSummary } from "../core/reflection";
import { joinPath } from "../core/storage/adapter";
import { syncTrophies, lockedRules, parseTrophies, toastsFor, trophyIcon, trophyName, TROPHIES_PATH, type TrophyFacts, type TrophyRecord } from "../core/trophies";
import type { TrophyService, TrophyVM } from "../ui/vm/trophies";
import type { WrapupService, WrapupVM } from "../ui/vm/wrapup";
import { overviewOf, optionsOf } from "./calendar-service";
import type { EventNotes } from "./events";
import { dateLabel } from "./home-vm";
import type { LoopContext } from "./loop";
import type { UiServiceHost } from "./ui-services";
import { tr } from "../core/i18n";

export const WRAPUP_FOCUS_JOB = "wrapup_focus";

export interface ReflectionHost extends UiServiceHost {
  events: EventNotes;
  /** Opens a note in its own tab (src/main.ts). */
  openNote(link: string): Promise<void>;
}

function hasAiKey(p: UiServiceHost): boolean {
  return !!(p.data.secrets.get(SECRET_IDS.deepseek) || p.data.secrets.get(SECRET_IDS.gemini));
}

const allTree = (p: UiServiceHost, ctx: LoopContext): ScopeNode[] => scopeTree(overviewOf(p, ctx));

async function readEntry(p: UiServiceHost, day: string): Promise<JournalEntry | null> {
  const path = journalPath(day);
  return (await p.data.storage.exists(path)) ? parseJournal(await p.data.storage.readText(path)) : null;
}

/** Label of what the user ticked: the deepest node that holds them all. */
function pickedLabel(nodes: readonly ScopeNode[], ids: readonly string[], fallback: string): string {
  const holder = nodes.find((n) => ids.every((id) => n.statIds.includes(id)));
  if (!holder) return fallback;
  return holder.statId ? fallback : pickedLabel(holder.children, ids, holder.label);
}

function tilesOf(w: WeekSummary): WrapupVM["tiles"] {
  const min = Math.round(w.ms / 60_000);
  return [
    { label: tr("Time"), value: min >= 60 ? tr("{0} h {1} min", { "0": Math.floor(min / 60), "1": min % 60 }) : tr("{min} min", { min }) },
    { label: tr("Tasks"), value: String(w.tasks) },
    { label: tr("Accuracy"), value: w.accuracy === null ? "–" : `${Math.round(w.accuracy * 100)} %`, ...(w.attempted ? { sub: tr("{correct} of {attempted} right", { correct: w.correct, attempted: w.attempted }) } : {}) },
    { label: tr("Streak"), value: String(w.streak), sub: tr("best {bestStreak}", { bestStreak: w.bestStreak }) },
    { label: tr("Dailys"), value: tr("{dailysDone} of 7", { dailysDone: w.dailysDone }) },
  ];
}

function isDone(ctx: LoopContext, day: string): boolean {
  return ctx.events.some((e) => e.ev === "session_end" && e.session === `${WRAP_UP_ID_PREFIX}${day}` && e.completed);
}

export function createWrapupService(p: ReflectionHost, afterSave: () => void): WrapupService {
  const summary = (ctx: LoopContext, day: string) => weekSummary({ day, now: p.loop.now(), events: ctx.events, stats: ctx.stats, shared: ctx.shared, snapshot: ctx.snapshot, seeds: ctx.seeds });

  return {
    async load(dayParam) {
      const ctx = await p.loop.context();
      const day = dayParam || ctx.today;
      if (day > ctx.today) throw new Error(`This Wrap-Up is planned for ${dateLabel(day)}; it opens on that day.`);
      const w = summary(ctx, day);
      const saved = await readEntry(p, day);
      return {
        day,
        week: isoWeek(day),
        rangeLabel: `${dateLabel(w.from).slice(0, 6)} – ${dateLabel(w.to)}`,
        tiles: tilesOf(w),
        gains: w.gains,
        losses: w.losses,
        answers: { howWas: saved?.howWas ?? "", weakSpots: saved?.weakSpots ?? "", focusText: saved?.focusText ?? "", mood: saved?.mood ?? null, sleep: saved?.sleep ?? null, stress: saved?.stress ?? null },
        focusStatIds: saved?.focusStats ?? [],
        focusLabel: saved?.focusLabel ?? "",
        tree: optionsOf(allTree(p, ctx)),
        hasAiKey: hasAiKey(p),
        alreadyDone: isDone(ctx, day),
      };
    },

    async save(day, input) {
      const ctx = await p.loop.context();
      const focusText = input.focusText.trim();
      const path = journalPath(day);
      const previous = (await p.data.storage.exists(path)) ? await p.data.storage.readText(path) : undefined;
      const job = jobFocusOnResave(previous === undefined ? null : parseJournal(previous), { ...input, focusText });
      const picked = job ? job.focusStats : input.focusStatIds;
      const entry: JournalEntry = {
        week: isoWeek(day),
        date: day,
        howWas: input.howWas,
        weakSpots: input.weakSpots,
        focusText,
        mood: input.mood,
        sleep: input.sleep,
        stress: input.stress,
        // The whole entry goes to the job (the user's decision), unless stats were picked by hand.
        ...(job ?? {
          focusLabel: picked.length ? pickedLabel(allTree(p, ctx), picked, fallbackFocusLabel(focusText)) : "",
          focusStats: [...picked],
          focusPending: !picked.length && hasJournalText({ howWas: input.howWas, weakSpots: input.weakSpots, focusText }),
        }),
      };
      await p.data.storage.writeText(path, serializeJournal(entry, summary(ctx, day), previous));
      if (!isDone(ctx, day)) {
        const session = `${WRAP_UP_ID_PREFIX}${day}`;
        await p.data.log.append({ ev: "session_start", session, plan: { kind: "wrapup", day, id: session, items: [], minutes: 5 } });
        await p.data.log.append({ ev: "session_end", session, completed: true, ms: 0 });
      }
      let focusMessage: string;
      if (picked.length) focusMessage = tr("Next week's Dailys spend a quarter of their time on {focusLabel}.", { focusLabel: entry.focusLabel });
      else if (!entry.focusPending) focusMessage = tr("No focus: next week's Dailys stay as they are.");
      else if (!hasAiKey(p)) focusMessage = tr("No AI key, so your journal stays in the note. Pick stats by hand to use it.");
      else if (await queueFocus(p, day)) focusMessage = tr("Your journal is being turned into stats for next week's Dailys.");
      else focusMessage = tr("Your main device turns the journal into stats.");
      afterSave();
      void p.trophies.sync().catch((e: unknown) => console.warn("[studied-u] trophy check failed", e));
      return { notePath: joinPath(p.settings.dataFolder, path), focusMessage };
    },

    openNote: (path) => void p.openNote(path),
  };
}

/** Queues the job on the main device; false elsewhere. The handler checks the note, so a double run costs nothing. */
async function queueFocus(p: UiServiceHost, day: string): Promise<boolean> {
  if (!p.settings.isMainDevice) return false;
  await p.stats.queue.enqueue({ kind: WRAPUP_FOCUS_JOB, key: `${WRAPUP_FOCUS_JOB}:${isoWeek(day)}`, label: tr("Wrap-Up focus {0}", { "0": isoWeek(day) }), payload: { day } });
  return true;
}

/** Only the note's focus answer + the topic tree go out; the result lands in the note's frontmatter. */
export function wrapupFocusHandler(p: UiServiceHost): JobHandler {
  return async (job) => {
    const day = String(job.payload.day ?? "");
    const path = journalPath(day);
    if (!(await p.data.storage.exists(path))) return;
    const entry = parseJournal(await p.data.storage.readText(path));
    if (!entry?.focusPending || entry.focusStats.length || !hasJournalText(entry)) return;
    const ctx = await p.loop.context();
    const tree = allTree(p, ctx);
    if (!tree.length) return;
    const r = await runWrapupFocus(p.ai.router, { journal: entry, tree });
    // Re-read: the note may have changed while the job ran. An answer that names nothing is not asked again.
    const next = applyFocusResult(await p.data.storage.readText(path), answersHash(entry), r);
    if (next === null) return;
    await p.data.storage.writeText(path, next);
    p.loop.changes.trigger();
  };
}

/**
 * A Wrap-Up saved on another device (or before a key existed) still waits for its focus: the main device picks it up,
 * at most once per study day, so a failing job can't call the AI on every Home load.
 */
export function focusSweeper(p: UiServiceHost): (ctx: LoopContext) => Promise<void> {
  let sweptFor: string | null = null;
  return async (ctx) => {
    if (sweptFor === ctx.today || !p.settings.isMainDevice || !hasAiKey(p)) return;
    sweptFor = ctx.today;
    for (let i = 0; i <= 7; i++) {
      const day = addDays(ctx.today, -i);
      const e = await readEntry(p, day);
      if (e?.date && e.focusPending) await queueFocus(p, e.date);
    }
  };
}

const SEEN_KEY = "studied-u-trophies-seen";

const toVm = (t: TrophyRecord): TrophyVM => ({ name: trophyName(t.Name), description: t.Description, icon: trophyIcon(t.Name), dateLabel: dateLabel(t.Date) });

/** Keeps trophies.json up to date and tells the toast about trophies this device hasn't shown yet. */
export class Trophies implements TrophyService {
  private readonly listeners = new Set<(t: TrophyVM) => void>();
  private running: Promise<TrophyRecord[]> | null = null;

  constructor(private readonly p: ReflectionHost) {}

  subscribe(fn: (t: TrophyVM) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private async facts(ctx: LoopContext): Promise<TrophyFacts> {
    const { p } = this;
    const tiers = new Map(ctx.stats.map((s) => [s.id, s.tier]));
    const mastery = fsrsMastery(ctx.snapshot, { now: p.loop.now(), tierOf: (id) => tiers.get(id), retention: ctx.shared.retention });
    const subjects = (ctx.subjects ?? []).map((sub) => {
      const core = ctx.stats.filter((s) => s.subject === sub.id && s.tier === "core" && s.status !== "orphaned" && s.status !== "archived");
      let last: Date | null = null;
      let sum = 0;
      for (const s of core) {
        sum += mastery.get(s.id)?.mastery ?? 0;
        const review = ctx.snapshot.states.get(s.id)?.card.last_review;
        if (review && (!last || review > last)) last = new Date(review);
      }
      return { name: sub.name, coreMastery: core.length ? sum / core.length : 0, coreCount: core.length, lastDay: last ? studyDay(last, ctx.shared.dayStart) : null };
    });
    const exams = (await p.events.list()).filter((e) => e.type === "exam").map((e) => ({ id: e.id, title: e.title, date: e.date, grade: e.grade ?? null }));
    return { today: ctx.today, dayStart: ctx.shared.dayStart, events: ctx.events, exams, subjects };
  }

  private async run(ctx?: LoopContext): Promise<TrophyRecord[]> {
    const { p } = this;
    const c = ctx ?? (await p.loop.context());
    await p.loop.extras.noteEmptyPreps(c).catch((e: unknown) => console.warn("[studied-u] Test-Prep check failed", e));
    const { list } = await syncTrophies(p.data.storage, await this.facts(c));
    // The first run on a device only remembers what exists; old trophies are no news.
    const raw: unknown = p.app.loadLocalStorage(SEEN_KEY);
    const seen = Array.isArray(raw) ? new Set(raw as string[]) : null;
    if (seen) for (const t of toastsFor(list, seen)) for (const fn of this.listeners) fn(toVm(t));
    if (!seen || list.some((t) => !seen.has(t.Name))) p.app.saveLocalStorage(SEEN_KEY, list.map((t) => t.Name));
    return list;
  }

  /** Runs one sync at a time; a call during a running one shares its result. */
  sync(ctx?: LoopContext): Promise<TrophyRecord[]> {
    this.running ??= this.run(ctx).finally(() => (this.running = null));
    return this.running;
  }

  async load() {
    let list: TrophyRecord[];
    try {
      list = await this.sync();
    } catch (e) {
      console.warn("[studied-u] trophy rules failed, showing the file", e);
      const { storage } = this.p.data;
      list = (await storage.exists(TROPHIES_PATH)) ? parseTrophies(await storage.readText(TROPHIES_PATH)) : [];
    }
    return {
      earned: list.map(toVm).reverse(),
      locked: lockedRules(list).map((r) => ({ name: tr(r.name), description: r.howTo, icon: r.icon, dateLabel: null })),
    };
  }
}
