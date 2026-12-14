// Real Review/Stats/Settings services for the UI (src/ui/vm/{review,stats,settings}.ts), backed by plugin.data,
// plugin.scanner, plugin.stats (stores + job queue) and Obsidian. Everything reads `plugin.*` lazily, because a
// data-folder change rebuilds plugin.data / plugin.stats.

import { FIRST_RUN_STEPS, firstRunStep } from "../core/first-run";
import { type App, getLanguage } from "obsidian";
import { addDays } from "../core/clock";
import { summarizeAiLog } from "../core/ai/summary";
import type { DeviceSettings, SharedSettings } from "../core/model/settings";
import { SECRET_IDS, type SecretStore } from "../core/secrets";
import { patchShared, renameSubject, setFolderExcluded, setSubjectHidden, setSubjectLanguage, subjectsForSettings, utcMonth } from "../core/settings-ops";
import type { QueueSnapshot } from "../core/jobs/queue";
import { fsrsMastery } from "../core/fsrs/model";
import type { LogEventInput } from "../core/model/log";
import type { Task } from "../core/model/task";
import { loadQuotes, quoteOfDay } from "../core/quotes";
import { dailyRun } from "../core/session/calendar";
import { backlogAdvice, backlogHistory } from "../core/session/backlog";
import { OFFLINE_EXPLAIN_PREFIX, runId, sessionRuns } from "../core/session/extras";
import type { SessionKind } from "../core/model/session";
import { noteTitle, statTopic } from "../core/session/loop";
import { masteryAroundSession, sessionResults } from "../core/session/results";
import { resumeSession, startSession, type Step } from "../core/session/runner";
import { gradeCalc } from "../core/calc/grade";
import { MistakeStore, mistakeProposals, type MistakeProposal } from "../core/calc/mistakes";
import { gradeShort } from "../core/tasks/ai";
import { defaultTopicNameOf } from "../core/session/planner";
import type { HomeVM } from "../ui/vm/home";
import type { LiveSessionVM, ResultStatVM, SessionService } from "../ui/vm/session";
import type { AIRouter } from "../core/ai/router";
import { buildOverview, findNode, statsBelow } from "../core/stats/overview";
import type { StatsPipeline } from "../core/stats/pipeline";
import { validateDataFolder } from "../core/storage/adapter";
import { readMergedLog } from "../core/storage/log";
import type { ReviewService } from "../ui/vm/review";
import type { PacksVM, SettingsJobs, SettingsService, SettingsVM } from "../ui/vm/settings";
import { TaskBank } from "../core/tasks/bank";
import type { PackLibrary } from "./packs";
import type { StatsService } from "../ui/vm/stats";
import type { DataLayer } from "./data";
import { countVaultAnchors, removeVaultAnchors, type AnchorCount } from "./maintenance";
import type { VaultScanner } from "./scanner";
import { cleanHeading } from "../core/scan/blocks";
import type { LoopContext, StudyLoop } from "./loop";
import { getLang, type LangSetting, locale, resolveLang, tr } from "../core/i18n";
import { setSubjectLangs } from "../core/i18n/ai";

/** What the services need from the plugin (StudiedUPlugin satisfies it). */
export interface UiServiceHost {
  app: App;
  settings: DeviceSettings;
  data: DataLayer;
  scanner: VaultScanner;
  stats: StatsPipeline;
  /** Daily loop: context (log, snapshot, bank), plans, Home sidebar (src/obsidian/loop.ts). */
  loop: StudyLoop;
  ai: { router: AIRouter };
  saveSettings(): Promise<void>;
  /** Uses the language setting now and reloads the open Studied.u views in it. */
  applyLanguage(setting: LangSetting): void;
  /** Opens a note from the app in its own tab; Android back comes home (src/main.ts). */
  openNote(link: string): Promise<void>;
  /** Trophy rules → trophies.json + toast (src/obsidian/reflection.ts). */
  trophies: { sync(ctx?: LoopContext): Promise<unknown> };
  /** Quiz packs (src/obsidian/packs.ts). */
  packs?: Pick<PackLibrary, "scan" | "sync" | "last" | "title" | "practise">;
}

const notMain = () => tr("Only the main device writes IDs into your notes. Turn on “Main device” in Settings › Device & data.");

/** "27.11. 14:02" (local time). */
function shortTime(iso: string): string {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}. ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Settings › Quiz packs: the packs as checked now, with the number of their tasks in the bank. */
async function packsVM(p: UiServiceHost): Promise<PacksVM> {
  const main = p.settings.isMainDevice;
  const parsed = p.packs ? await p.packs.scan() : [];
  const imported = new Map<string, number>();
  for (const bank of (await new TaskBank(p.data.storage, p.data.deviceId).loadAll()).values())
    for (const t of bank.tasks) if (t.source === "pack" && t.origin?.file) imported.set(t.origin.file, (imported.get(t.origin.file) ?? 0) + 1);
  const names = new Map((p.scanner.subjectIndex()?.subjects ?? []).map((s) => [s.id, s.name]));
  const last = p.packs?.last;
  return {
    main,
    status: !main
      ? tr("Packs are imported on your main device. Here they are only checked.")
      : last
        ? tr("Imported automatically after a sync. Last import {0}.", { "0": shortTime(last.at) })
        : tr("Imported automatically after a sync. Not imported yet."),
    packs: parsed.map(({ report: r }) => ({
      folder: r.folder,
      title: r.title,
      subject: r.subject ? (names.get(r.subject) ?? r.subject) : null,
      exam: r.examId,
      entries: r.entries,
      valid: r.valid,
      imported: imported.get(r.folder) ?? 0,
      problems: r.problems,
      warnings: r.warnings,
    })),
  };
}

async function pendingBlocks(p: UiServiceHost): Promise<number> {
  return (await p.stats.inbox.list()).reduce((n, x) => n + x.blocks.length, 0);
}

/** Repeated calculation mistakes in the merged log that are not a skill yet and were not declined (plan §15.6). */
async function pendingMistakes(p: UiServiceHost): Promise<MistakeProposal[]> {
  try {
    const ctx = await p.loop.context();
    const subjectOf = new Map<string, string>();
    for (const [subject, list] of Object.entries(ctx.tasks)) for (const t of list) subjectOf.set(t.id, subject);
    const { declined } = await new MistakeStore(p.data.storage).get();
    return mistakeProposals(ctx.events, { now: p.loop.now(), subjectOf: (id) => subjectOf.get(id) ?? null, skills: ctx.stats.filter((s) => s.kind === "skill"), declined });
  } catch (e) {
    console.warn("[studied-u] repeated mistakes unavailable", e);
    return [];
  }
}

/** Calls fn whenever a job finished or failed (not for the initial snapshot). */
function onJobsSettled(p: UiServiceHost, fn: () => void): () => void {
  let last: string | null = null;
  return p.stats.queue.subscribe((s) => {
    const key = `${s.done}/${s.failed}`;
    if (last !== null && key !== last) fn();
    last = key;
  });
}

export function createReviewService(p: UiServiceHost): ReviewService {
  return {
    async load() {
      const index = p.scanner.subjectIndex();
      const notes = await p.stats.inbox.list();
      const mistakes = await pendingMistakes(p);
      return {
        canWrite: p.settings.isMainDevice,
        readOnlyReason: p.settings.isMainDevice ? null : notMain(),
        notes: notes.map((n) => {
          const subject = index?.byId(n.subject);
          return {
            file: n.file,
            title: n.file.split("/").pop()!.replace(/\.md$/i, ""),
            subjectName: subject?.name ?? n.subject,
            areaName: (n.area && subject?.areas.find((a) => a.id === n.area)?.name) || n.area,
            cardLinks: n.cardLinks.length,
            blocks: n.blocks.map((b) => ({ hash: b.hash, kind: b.kind, text: b.text, headingPath: b.headingPath.map(cleanHeading), stats: b.stats.map((s) => ({ ...s })) })),
          };
        }),
        mistakes: mistakes.map((m) => ({ key: m.key, subjectName: index?.byId(m.subject)?.name ?? m.subject, category: m.category, text: m.text, count: m.count })),
      };
    },
    count: async () => (await pendingBlocks(p)) + (await pendingMistakes(p)).length,
    save: (file, hash, stats) => p.stats.edit(file, hash, stats.map((s) => ({ ...s }))),
    async accept(file, hashes) {
      const r = await p.stats.accept(file, hashes);
      return { created: r.created.length, stale: r.stale.length, retry: r.retry.length };
    },
    async reject(file, hashes) {
      for (const h of hashes) await p.stats.reject(file, h);
    },
    async acceptMistake(key) {
      if (!p.settings.isMainDevice) throw new Error(notMain());
      const m = (await pendingMistakes(p)).find((x) => x.key === key);
      if (!m) return tr("Already handled.");
      const name = p.scanner.subjectIndex()?.byId(m.subject)?.name ?? m.subject;
      await p.stats.addSkills([{ subject: m.subject, subjectName: name, text: m.text }]);
      return tr("Skill added to {name}: “{text}”. Calculation tasks and their grading now watch for it.", { name, text: m.text });
    },
    async declineMistake(key) {
      if (!p.settings.isMainDevice) throw new Error(notMain());
      await new MistakeStore(p.data.storage).decline(key, p.loop.now().toISOString());
    },
    subscribe: (fn) => onJobsSettled(p, fn),
  };
}

export function createStatsService(p: UiServiceHost): StatsService {
  return {
    async load() {
      // The loop replays the merged log incrementally (in-memory / per-device cache snapshot).
      const ctx = await p.loop.context();
      const { shared, stats } = ctx;
      const assignments = ctx.assignments ?? {};
      const index = p.scanner.subjectIndex();
      const tiers = new Map(stats.map((s) => [s.id, s.tier]));
      const mastery = fsrsMastery(ctx.snapshot, { now: p.loop.now(), tierOf: (id) => tiers.get(id), retention: shared.retention });
      const subjects = (index?.subjects ?? []).map((s) => ({ id: s.id, name: s.name, ...(s.emoji ? { emoji: s.emoji } : {}), hidden: s.hidden, areas: s.areas.map((a) => ({ id: a.id, name: a.name })) }));
      return {
        subjects: buildOverview({ subjects, stats: [...stats], assignments, mastery }),
        reviewCount: await pendingBlocks(p),
        masterySource: tr("FSRS mastery from your answers on all devices, started from the imported Spaced Repetition history of linked flashcards. Never practised = 0 %."),
      };
    },
    openStat(stat) {
      void p.openNote(`${stat.file}#^${stat.anchor}`);
    },
    async focus(nodeId, opts = {}) {
      const ctx = await p.loop.context();
      const index = p.scanner.subjectIndex();
      const tiers = new Map(ctx.stats.map((s) => [s.id, s.tier]));
      const mastery = fsrsMastery(ctx.snapshot, { now: p.loop.now(), tierOf: (id) => tiers.get(id), retention: ctx.shared.retention });
      const subjects = (index?.subjects ?? []).map((s) => ({ id: s.id, name: s.name, hidden: s.hidden, areas: s.areas.map((a) => ({ id: a.id, name: a.name })) }));
      let node = null;
      for (const sub of buildOverview({ subjects, stats: [...ctx.stats], assignments: ctx.assignments ?? {}, mastery })) node ??= findNode(sub.areas, nodeId);
      const stat = ctx.stats.find((s) => s.id === nodeId);
      const statIds = node ? statsBelow(node).map((s) => s.id) : stat ? [stat.id] : [];
      if (!statIds.length) return { message: tr("No stats to focus on here.") };
      const label = node?.label ?? stat!.text.slice(0, 40);
      const when = opts.when ?? "now";
      const s = await p.loop.extras.createFocus({ statIds, label, when: when === "tomorrow" ? addDays(ctx.today, 1) : when, repeatDays: opts.repeatDays ?? 1 }, ctx);
      const days = s.repeatDays ?? 1;
      const n = s.statIds.length;
      const first = s.scheduledFor ?? ctx.today;
      const message =
        first === ctx.today
          ? tr("Focus on {label} ({n} stat) is in today’s TO-DO’s{3}.|Focus on {label} ({n} stats) is in today’s TO-DO’s{3}.", { label, n, "3": days > 1 ? tr(" and the next day| and the next {n} days", { n: days - 1 }) : "" })
          : tr("Focus on {label} planned for {1}{2}.", { label, "1": first.split("-").reverse().join("."), "2": days > 1 ? tr(" ({days} days)", { days }) : "" });
      return first === ctx.today && when === "now" ? { message, sessionId: runId(s.id, ctx.today) } : { message };
    },
  };
}

function jobsOf(s: QueueSnapshot): SettingsJobs {
  return { running: s.running?.label ?? null, queued: s.queued, failed: s.failed, waitingUntil: s.waitingUntil };
}

function keysOf(secrets: SecretStore): SettingsVM["keys"] {
  return { deepseek: !!secrets.get(SECRET_IDS.deepseek), gemini: !!secrets.get(SECRET_IDS.gemini) };
}

export function createSettingsService(p: UiServiceHost): SettingsService {
  let lastCount: AnchorCount | null = null;

  const paths = () => p.app.vault.getMarkdownFiles().map((f) => f.path);
  const rescanLater = () =>
    void p.scanner
      .fullScan()
      .then(() => (p.settings.isMainDevice ? p.stats.reconcileAll() : null))
      .catch((e: unknown) => console.error("[studied-u] rescan after settings change failed", e));

  async function load(): Promise<SettingsVM> {
    const shared = await p.data.loadShared();
    const month = utcMonth(new Date());
    let summary = summarizeAiLog([]);
    try {
      summary = summarizeAiLog((await readMergedLog(p.data.storage, { fromMonth: month, toMonth: month })).events);
    } catch (e) {
      console.warn("[studied-u] reading the AI log failed", e);
    }
    return {
      language: { setting: shared.language, current: getLang(), app: resolveLang("auto", getLanguage()) },
      keys: keysOf(p.data.secrets),
      device: { isMainDevice: p.settings.isMainDevice, devMode: p.settings.devMode, dataFolder: p.settings.dataFolder, deviceId: p.data.deviceId },
      subjects: subjectsForSettings(paths(), shared, p.settings.dataFolder),
      daily: { dailyMinutes: shared.dailyMinutes, subjectsPerDaily: shared.subjectsPerDaily, newStatsPerDay: shared.newStatsPerDay, dayStart: shared.dayStart },
      triggerWords: [...shared.triggerWords],
      ai: { month, summary },
      jobs: jobsOf(p.stats.queue.snapshot()),
      reviewCount: await pendingBlocks(p),
    };
  }

  async function editShared(fn: (s: SharedSettings) => SharedSettings, rescan = false): Promise<SettingsVM> {
    const next = fn(await p.data.loadShared());
    await p.data.saveShared(next);
    setSubjectLangs(next.subjects);
    if (rescan) rescanLater();
    return load();
  }

  return {
    load,
    async setKey(provider, value) {
      p.data.secrets.set(SECRET_IDS[provider], value.trim());
      return load();
    },
    async setDevice(patch) {
      if (patch.dataFolder !== undefined) {
        const v = validateDataFolder(patch.dataFolder.trim() || "Studied.u");
        if (!v.ok) return { vm: await load(), error: v.error };
        p.settings.dataFolder = v.path;
      }
      if (patch.isMainDevice !== undefined) p.settings.isMainDevice = patch.isMainDevice;
      if (patch.devMode !== undefined) p.settings.devMode = patch.devMode;
      await p.saveSettings();
      return { vm: await load(), error: null };
    },
    renameSubject: (id, name) => editShared((s) => renameSubject(s, id, name)),
    async setLanguage(setting) {
      const vm = await editShared((s) => ({ ...s, language: setting }));
      p.applyLanguage(setting);
      return vm;
    },
    setSubjectLanguage: (id, language) => editShared((s) => setSubjectLanguage(s, id, language)),
    setSubjectHidden: (id, hidden) => editShared((s) => setSubjectHidden(s, id, hidden), true),
    setAreaExcluded: (folder, excluded) => editShared((s) => setFolderExcluded(s, folder, excluded), true),
    setDaily: (patch) => editShared((s) => patchShared(s, patch)),
    setTriggerWords: (words) => editShared((s) => patchShared(s, { triggerWords: words })),
    async backlog() {
      const ctx = await p.loop.context();
      const { backlog } = p.loop.plan(ctx.today, ctx);
      return backlogAdvice({ day: ctx.today, backlog }, backlogHistory(ctx.events), ctx.shared.dailyMinutes);
    },

    async rescan() {
      const s = await p.scanner.fullScan();
      if (p.settings.isMainDevice) await p.stats.reconcileAll();
      return { ok: true, message: tr("Scanned {0}, {blocks} blocks ({anchored} with IDs), {3} in {ms} ms.", { "0": tr("{n} note|{n} notes", { n: s.notes }), blocks: s.blocks, anchored: s.anchored, "3": tr("{n} card|{n} cards", { n: s.cards }), ms: s.ms }) };
    },
    async extractSubject(subjectId, areaId) {
      if (!p.settings.isMainDevice) return { ok: false, message: tr("Only the main device extracts stats.") };
      const index = p.scanner.subjectIndex();
      if (!index) return { ok: false, message: tr("The vault scan has not finished yet; try again in a moment.") };
      await p.stats.reconcileAll();
      let n = 0;
      for (const path of [...p.scanner.notes.keys()].sort()) {
        const c = index.classify(path);
        if (c.kind !== "subject" || c.subject !== subjectId || (areaId && c.area !== areaId)) continue;
        if (!(await p.stats.candidates(path)).length) continue;
        await p.stats.queueExtract(path, true);
        n++;
      }
      const wait = p.stats.queue.snapshot().waitingUntil;
      const subject = index.byId(subjectId);
      const name = subject?.areas.find((a) => a.id === areaId)?.name ?? subject?.name ?? subjectId;
      if (!n) return { ok: true, message: tr("No new blocks in {name}.", { name }) };
      return { ok: true, message: tr("Queued {0} of {name}{2}. Proposals land in the Review inbox.", { "0": tr("{n} note|{n} notes", { n: n }), name, "2": wait ? tr(" (waits for off-peak until {time})", { time: new Date(wait).toLocaleTimeString(locale()) }) : "" }) };
    },
    async regroup() {
      if (!p.settings.isMainDevice) return { ok: false, message: tr("Only the main device regroups topics.") };
      const n = await p.stats.regroupAll();
      return { ok: true, message: n ? tr("Queued {0} for regrouping.", { "0": tr("{n} Lernbereich|{n} Lernbereiche", { n: n }) }) : tr("No Lernbereich has stats yet.") };
    },
    async countIds() {
      lastCount = await countVaultAnchors(p.app);
      return { total: lastCount.total, notes: lastCount.files.length };
    },
    async removeIds() {
      if (!p.settings.isMainDevice) return { ok: false, message: tr("Only the main device may remove IDs.") };
      const count = lastCount ?? (await countVaultAnchors(p.app));
      lastCount = null;
      const n = await removeVaultAnchors(p.app, count.files.map((f) => f.file));
      rescanLater();
      return { ok: true, message: tr("Removed {0} from {1}. Stats keep their history and become orphaned.", { "0": tr("{n} ID|{n} IDs", { n: n }), "1": tr("{n} note|{n} notes", { n: count.files.length }) }) };
    },
    subscribeJobs: (fn) => p.stats.queue.subscribe((s) => fn(jobsOf(s))),
    packs: () => packsVM(p),
    async importPacks() {
      if (p.settings.isMainDevice) await p.packs?.sync();
      return packsVM(p);
    },
    practisePack: async (folder) => (p.packs ? p.packs.practise(folder) : { message: tr("Quiz packs are not loaded.") }),
  };
}

/** Title per session kind. */
export const SESSION_LOOKS: Record<SessionKind, { title: string }> = {
  daily: { title: "Daily" },
  testprep: { title: "Test-Prep" },
  repeatly: { title: "Repeatly" },
  focus: { title: "Focus" },
  wrapup: { title: "Wrap-Up" },
};

/**
 * The real live session: Daily (resume today's unfinished run or plan a new one with planDaily over the TaskBank),
 * Test-Prep / Repeatly / Focus run ids (loop.extras.planRun; an unfinished run resumes), log = plugin.data.log,
 * results from the merged log, Repeatly offer → sessions/<id>.json.
 */
export function createSessionService(p: UiServiceHost, fallback: Pick<SessionService, "htmlSource">): SessionService {
  let pending: Promise<unknown> = Promise.resolve();
  return {
    async open(params) {
      const id = params.id ?? "";
      await pending;
      const ctx = await p.loop.context();
      let kind: SessionKind = "daily";
      let step: Step | null = null;
      const extra: Task[] = [];
      if (id && !id.startsWith("daily-")) {
        if (id.startsWith("wrapup-")) throw new Error("The Wrap-Up has its own page; open it from the TO-DO list.");
        const runs = sessionRuns(ctx.events);
        const prev = runs.get(id);
        if (prev?.completed) throw new Error("This session is already done.");
        const r = await p.loop.extras.planRun(id, ctx).catch((e: unknown) => {
          if (prev) return null; // resume below even if it can't be re-planned
          throw e;
        });
        kind = r?.kind ?? prev!.plan.kind;
        if (r) extra.push(...r.extraTasks);
        if (prev && !prev.ended && params.fresh !== "1") step = resumeSession(ctx.events, { session: id });
        if (prev && !r) {
          // Resume only: recreate offline lessons of the logged plan.
          for (const it of prev.plan.items) if (it.task.startsWith(OFFLINE_EXPLAIN_PREFIX)) extra.push(offlineLesson(p, ctx, it.task.slice(OFFLINE_EXPLAIN_PREFIX.length)));
        }
        if (!step) {
          if (!r) throw new Error(`Unknown session “${id}”.`);
          if (r.plan.day !== ctx.today) throw new Error(`This session is planned for ${r.plan.day.split("-").reverse().join(".")}; it opens on that day.`);
          step = startSession(await p.loop.withPodcast(r.plan, ctx), id);
        }
      } else {
        const day = /^daily-(\d{4}-\d{2}-\d{2})/.exec(id)?.[1] ?? ctx.today;
        if (day !== ctx.today) throw new Error(`This Daily is planned for ${day.split("-").reverse().join(".")}; it opens on that day.`);
        const run = dailyRun(ctx.events, day);
        step = run.resume && params.fresh !== "1" ? resumeSession(ctx.events, { session: run.resume }) : null;
        if (!step) {
          const dp = p.loop.plan(day, ctx, run.nextId);
          if (!dp.plan.items.length)
            throw new Error("Nothing to practise yet: accept stats in the Review inbox and link flashcards or quizzes to them (or add an AI key for generated tasks).");
          step = startSession(await p.loop.withPodcast(dp.plan, ctx), run.nextId);
        }
      }
      const all = new Map<string, Task>();
      for (const list of Object.values(ctx.tasks)) for (const t of list) all.set(t.id, t);
      for (const t of extra) all.set(t.id, t);
      const tasks: Record<string, Task> = {};
      for (const it of step.state.plan.items) {
        const t = all.get(it.task);
        if (t) tasks[t.id] = t;
      }
      const look = SESSION_LOOKS[kind];
      const quote = quoteOfDay((await loadQuotes(p.data.storage)).daily, ctx.today);
      const vm: LiveSessionVM = { kind, title: look.title, quote, step, tasks };
      return vm;
    },
    log(events: LogEventInput[]) {
      for (const e of events) pending = pending.then(() => p.data.log.append(e)).catch((err: unknown) => console.error("[studied-u] writing the log failed", err));
    },
    async gradeShort(payload, answer, subject) {
      return gradeShort(p.ai.router, payload, answer, subject);
    },
    async gradeCalc(payload, statIds, input, subject) {
      // The subject's skill stats (repeated mistakes, plan §15.6) are the grader's known weak spots.
      const known = subject ? (await p.loop.context()).stats.filter((s) => s.kind === "skill" && s.subject === subject && s.status === "active").map((s) => s.text) : [];
      return gradeCalc(p.ai.router, payload, statIds, input, subject, known);
    },
    htmlSource: fallback.htmlSource,
    async podcastAudio(payload) {
      return URL.createObjectURL(new Blob([await p.data.storage.readBinary(payload.audio)], { type: "audio/mpeg" }));
    },
    async results(state) {
      await pending;
      const ctx = await p.loop.context();
      const byId = new Map(ctx.stats.map((s) => [s.id, s]));
      const names = new Map((ctx.subjects ?? []).map((s) => [s.id, s.name]));
      const m = masteryAroundSession(ctx.events, state.session, {
        now: p.loop.now(),
        tierOf: (id) => byId.get(id)?.tier,
        retention: ctx.shared.retention,
        seeds: ctx.seeds,
      });
      const res = sessionResults(state, m.before, m.after);
      void p.trophies.sync(ctx).catch((e: unknown) => console.warn("[studied-u] trophy check failed", e));
      const toVm = (c: (typeof res.stats)[number]): ResultStatVM => {
        const s = byId.get(c.id);
        if (!s) return { ...c, name: c.id, where: "" };
        const topic = defaultTopicNameOf(statTopic(s, ctx.assignments));
        return { ...c, name: s.text, where: [names.get(s.subject ?? "") ?? s.subject ?? "", topic || noteTitle(s.file)].filter(Boolean).join(" · ") };
      };
      return {
        session: res.session,
        title: SESSION_LOOKS[state.plan.kind].title,
        up: res.up.map(toVm),
        down: res.down.map(toVm),
        again: res.again.map(toVm),
        same: res.stats.length - res.up.length - res.down.length - res.again.length,
        totals: res.totals,
        repeatly: res.repeatly,
      };
    },
    async offerRepeatly(offer, choice) {
      await pending;
      return p.loop.extras.offerRepeatly(offer, choice, await p.loop.context());
    },
  };
}

/** Offline lesson for a stat (anchored note block), for resuming a Repeatly whose plan can't be rebuilt. */
function offlineLesson(p: UiServiceHost, ctx: LoopContext, statId: string): Task {
  return p.loop.extras.offlineLesson(statId, ctx);
}

/**
 * Home with the real sidebar parts (TO-DO's, streak, mini calendar, Upcoming from event notes) and the quote of the
 * day from quotes.json. Title and templates are fixed texts.
 */
export async function loadHome(p: UiServiceHost, fake: HomeVM): Promise<HomeVM> {
  const real = await p.loop.sidebar();
  const today = real.todos[0]?.date ?? fake.today;
  const step = firstRunStep({
    stats: (await p.loop.context()).stats.length,
    pendingReview: await pendingBlocks(p),
    hasKey: !!(p.data.secrets.get(SECRET_IDS.deepseek) || p.data.secrets.get(SECRET_IDS.gemini)),
    isMain: p.settings.isMainDevice,
  });
  return {
    ...fake,
    today,
    start: step && { number: step.number, of: FIRST_RUN_STEPS, label: step.label, route: step.route, params: step.params },
    quote: quoteOfDay((await loadQuotes(p.data.storage)).home, today),
    sidebar: {
      ...fake.sidebar,
      ...real,
    },
  };
}

export function createUiServices(p: UiServiceHost): { review: ReviewService; stats: StatsService; settings: SettingsService } {
  return { review: createReviewService(p), stats: createStatsService(p), settings: createSettingsService(p) };
}
