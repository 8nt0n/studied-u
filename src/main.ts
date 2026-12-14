import { addIcon, getLanguage, Notice, Plugin, type TAbstractFile, type WorkspaceLeaf } from "obsidian";
import "./obsidian/chrome.css";
import { FEATHER_ICON, ICON_ID } from "./icons";
import { validateDataFolder } from "./core/storage/adapter";
import { createDataLayer, type DataLayer } from "./obsidian/data";
import { anchorHideExtension } from "./obsidian/anchors/hide-extension";
import { registerBackButton } from "./obsidian/back-button";
import { VaultScanner } from "./obsidian/scanner";
import { createStatsPipeline } from "./obsidian/stats";
import { RESOLVE_SCOPE_JOB, resolveScopeHandler } from "./obsidian/calendar-service";
import { EventNotes } from "./obsidian/events";
import { EXAM_ANALYSIS_JOB } from "./core/exams";
import { ExamAnalyzer } from "./obsidian/exam-analysis";
import { focusSweeper, Trophies, WRAPUP_FOCUS_JOB, wrapupFocusHandler } from "./obsidian/reflection";
import { createMusicEngine } from "./obsidian/music";
import type { MusicEngine } from "./ui/music/engine";
import type { TaskService } from "./core/tasks/service";
import { removeAllAnchorsCommand } from "./obsidian/maintenance";
import { loadRecordedProposals } from "./obsidian/dev-proposals";
import type { StatsPipeline } from "./core/stats/pipeline";
import { STATS_PATH } from "./core/stats/store";
import { TOPICS_PATH } from "./core/stats/topics";
import { createAiLayer, type AiLayer } from "./ai/create";
import { createChatService } from "./obsidian/chat-host";
import type { ChatService } from "./ui/vm/chat";
import { obsidianTransport } from "./obsidian/ai-transport";
import { activeProxyUrl, proxyBaseUrls } from "./core/ai/dev-proxy";
import { SECRET_IDS } from "./core/secrets";
import { pretendNow, type Clock } from "./core/clock";
import { StudyLoop } from "./obsidian/loop";
import { openFromLink, WidgetStatusFile } from "./obsidian/widget";
import { WIDGET_DIR, WIDGET_LINK_ACTION } from "./core/session/widget";
import { LOG_DIR } from "./core/storage/log";
import { SHARED_SETTINGS_PATH } from "./core/storage/settings-file";
import { linkQuizStats } from "./obsidian/dev-quizzes";
import { PackLibrary } from "./obsidian/packs";
import { DEFAULT_SETTINGS, StudiedUSettingTab, type StudiedUSettings } from "./settings";
import { isRoute, ROUTES, type RouteParams } from "./ui/router.svelte";
import { registerDevSpikes } from "./spikes";
import { StudiedUView, VIEW_TYPE } from "./view";
import { type LangSetting, locale, resolveLang, setLang, tr } from "./core/i18n";
import { setSubjectLangs } from "./core/i18n/ai";

/** Body class while Studied.u is the front leaf of the main area (drives src/obsidian/chrome.css). */
const ACTIVE_CLASS = "su-active";

export default class StudiedUPlugin extends Plugin {
  override settings: StudiedUSettings = { ...DEFAULT_SETTINGS };
  /** Device ID, storage on the data folder, secrets, log writer (src/obsidian/data.ts). */
  data!: DataLayer;
  /** Subject notes → blocks, kept up to date (src/obsidian/scanner.ts). Read-only unless this is the main device. */
  scanner!: VaultScanner;
  /** The agent chat, shared by all views (src/obsidian/chat-host.ts). Also the way in for CDP checks. */
  chat(): ChatService {
    return createChatService(this);
  }

  /** AI router + providers (src/ai/create.ts): `plugin.ai.router.generateJSON(job, req)` / `.chat(req)`. */
  ai!: AiLayer;
  /**
   * Notes → atomic stats (src/core/stats/pipeline.ts): stats.json, topics.json, Review inbox, job queue.
   * Progress: `plugin.stats.queue.subscribe(snapshot => …)`. Writes and jobs only on the main device.
   * `plugin.stats.tasks` = TaskService (src/core/tasks): selection, generate_tasks / explain jobs on the same queue.
   */
  stats!: StatsPipeline & { tasks: TaskService };
  /**
   * Real time, or the devMode "pretend today is" day (settings.debugToday). Used by the log writer, the Daily loop
   * and mastery.
   */
  readonly clock: Clock = { now: () => pretendNow(new Date(), this.settings.devMode ? this.settings.debugToday : "") };
  /** Daily loop (src/obsidian/loop.ts): plans, Home sidebar, imported tasks, FSRS cache. `plugin.loop.debug` for CDP. */
  loop!: StudyLoop;
  /** Event notes <data>/Events/*.md (src/obsidian/events.ts): Calendar, Home Upcoming, exam scope. */
  events!: EventNotes;
  /** Trophy rules → trophies.json, toast, Trophies page (src/obsidian/reflection.ts). */
  trophies!: Trophies;
  exams!: ExamAnalyzer;
  /** The music player: one engine for all views, so it keeps playing across pages (src/ui/music/engine.ts). */
  music!: MusicEngine;
  /** <data>/widget/<device>.json for the Android home-screen widget (src/obsidian/widget.ts). `plugin.widget.debug` for CDP. */
  widget!: WidgetStatusFile;
  /** Quiz packs from <data>/packs (src/obsidian/packs.ts); `plugin.packs.last` for CDP. */
  packs!: PackLibrary;
  /** isMainDevice as last saved (saveSettings refreshes the stores when this device becomes main). */
  private wasMain = false;
  private scanDone: () => void = () => undefined;
  /** Resolves after the first full scan (or its failure); the widget's link plans the Daily only after it. */
  readonly firstScan = new Promise<void>((resolve) => (this.scanDone = resolve));

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.data = createDataLayer(this.app, this.settings, this.clock);
    await this.loadLanguage();
    this.events = new EventNotes(this.app, () => this.settings.dataFolder);
    this.trophies = new Trophies(this);
    this.exams = new ExamAnalyzer(this);
    this.loop = new StudyLoop(this);
    this.loop.sweepFocus = focusSweeper(this);
    this.widget = new WidgetStatusFile(this);
    this.packs = new PackLibrary(this);
    this.music = createMusicEngine(this);
    // Closures read this.data on every call, so a rebuilt data layer (dataFolder change) is picked up.
    this.ai = createAiLayer({
      transport: obsidianTransport,
      keys: {
        deepseek: () => this.data.secrets.get(SECRET_IDS.deepseek),
        gemini: () => this.data.secrets.get(SECRET_IDS.gemini),
      },
      settings: () => this.data.loadShared(),
      log: (e) => this.data.log.append(e),
      baseUrls: () => {
        const url = activeProxyUrl(this.settings);
        return url ? proxyBaseUrls(url) : null;
      },
    });

    addIcon(ICON_ID, FEATHER_ICON);
    this.registerView(VIEW_TYPE, (leaf) => new StudiedUView(leaf, this));
    this.addRibbonIcon(ICON_ID, tr("Open Studied.u"), () => void this.activateView());
    this.addCommand({ id: "open", name: tr("Open"), callback: () => void this.activateView() });
    this.addSettingTab(new StudiedUSettingTab(this.app, this));
    this.scanner = new VaultScanner(this.app, {
      dataFolder: () => this.settings.dataFolder,
      isMainDevice: () => this.settings.isMainDevice,
      loadSettings: () => this.data.loadShared(),
      onUpdate: (paths, reason) => {
        // The full scan on start is reconciled once it is done (no automatic extraction for the whole vault).
        if (reason === "change") void this.stats?.onNotesChanged(paths).catch((e: unknown) => console.error("[studied-u] stats update failed", e));
        // Flashcards / label quizzes → bank tasks (main device, debounced).
        this.loop?.scheduleImport();
      },
      // The Review inbox is keyed by path: move it along before the new path is scanned and extracted.
      onRename: (oldPath, newPath) => void this.stats?.renamePath(oldPath, newPath).catch((e: unknown) => console.error("[studied-u] moving the inbox failed", e)),
    });
    this.scanner.register(this);
    // stats.json / topics.json changed on disk (sync, another device): re-read them (no-op for our own writes).
    const onDataFile = (file: TAbstractFile) => {
      const folder = this.settings.dataFolder;
      if (file.path === `${folder}/${STATS_PATH}` || file.path === `${folder}/${TOPICS_PATH}`)
        void this.stats?.refresh().catch((e: unknown) => console.error("[studied-u] reloading stats failed", e));
      // A session ended, a sync brought another device's log, the day start changed: the widget's streak follows.
      if (file.path.startsWith(`${folder}/${LOG_DIR}/`) || file.path === `${folder}/${SHARED_SETTINGS_PATH}`) this.widget?.schedule();
      // A sync brought a quiz pack (or a part of it): the main device imports it once the files are there.
      if (this.packs?.isPackPath(file.path)) this.packs.schedule();
      // Log / task bank / stats written (a session, a sync, an import): Home shows the new data.
      if (file.path.startsWith(`${folder}/`) && !file.path.startsWith(`${folder}/${WIDGET_DIR}/`)) this.loop?.changes.trigger();
    };
    this.registerEvent(this.app.vault.on("modify", onDataFile));
    this.registerEvent(this.app.vault.on("create", onDataFile));
    // Event notes deleted / renamed by hand: Calendar and Home reload.
    const onEventFile = (file: TAbstractFile, oldPath?: string) => {
      if (this.events.isEventFile(file) || (oldPath && this.events.isEventFile(oldPath))) this.loop?.changes.trigger();
    };
    this.registerEvent(this.app.vault.on("delete", (f) => onEventFile(f)));
    this.registerEvent(this.app.vault.on("rename", (f, old) => onEventFile(f, old)));
    // A pack deleted or renamed: its tasks are retired (or move with the folder).
    const onPackGone = (file: TAbstractFile, oldPath?: string) => {
      if (this.packs?.isPackPath(file.path) || (oldPath && this.packs?.isPackPath(oldPath))) this.packs.schedule();
    };
    this.registerEvent(this.app.vault.on("delete", (f) => onPackGone(f)));
    this.registerEvent(this.app.vault.on("rename", (f, old) => onPackGone(f, old)));
    this.stats = this.makeStatsPipeline();
    this.registerStatsCommands();
    // The Android widget's tap link (android-widget/): obsidian://studied-u?open=daily opens today's Daily.
    this.registerObsidianProtocolHandler(WIDGET_LINK_ACTION, (params) => {
      void openFromLink(this, params).catch((e: unknown) => console.error("[studied-u] opening the Daily from the link failed", e));
    });
    this.addCommand({
      id: "scan-notes",
      name: tr("Scan notes (full scan)"),
      callback: async () => {
        const s = await this.scanner.fullScan();
        new Notice(tr("Studied.u: {notes} notes, {blocks} blocks ({anchored} anchored), {cards} cards in {ms} ms", { notes: s.notes, blocks: s.blocks, anchored: s.anchored, cards: s.cards, ms: s.ms }));
      },
    });
    // Hides " ^su-xxxxxx" anchor IDs in the editor unless the cursor is on that line (plan §3.1, spike 2).
    this.registerEditorExtension(anchorHideExtension());
    if (this.settings.devMode) registerDevSpikes(this);
    // On mobile the navbar is hidden while Studied.u is in front: Android back leaves it (as does Settings).
    registerBackButton(this, {
      isStudiedUInFront: () => {
        const { workspace } = this.app;
        return (
          workspace.getMostRecentLeaf()?.view.getViewType() === VIEW_TYPE &&
          workspace.leftSplit.collapsed &&
          workspace.rightSplit.collapsed
        );
      },
      leave: () => this.leave(),
      returnToApp: () => this.returnFromNote(),
    });

    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.updateChrome()));
    // Back in the app: a sync may have brought pack files without vault events (main device, cheap check).
    const checkPacks = () => void this.packs?.checkForChanges().catch((e: unknown) => console.warn("[studied-u] checking quiz packs failed", e));
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf?.view.getViewType() === VIEW_TYPE) checkPacks();
      }),
    );
    this.registerDomEvent(document, "visibilitychange", () => {
      if (document.visibilityState === "visible") checkPacks();
    });
    this.registerEvent(this.app.workspace.on("layout-change", () => this.updateChrome()));
    this.app.workspace.onLayoutReady(() => {
      void (async () => {
        // A stats.json / topics.json that can't be read (e.g. a newer schema version) must not stop the scan.
        try {
          await this.stats.init();
        } catch (e) {
          console.error("[studied-u] stats init failed", e);
        }
        const statsError = this.stats.loadError;
        if (statsError) {
          console.error("[studied-u] stats unreadable", statsError);
          new Notice(tr("Studied.u: your stats could not be read, so stat checks and AI jobs are paused.\n{message}", { message: statsError.message }), 0);
        }
        await this.scanner.fullScan();
        this.scanDone();
        if (this.settings.isMainDevice && !statsError) {
          await this.stats.reconcileAll();
          await this.loop.importTasks();
          await this.packs.sync().catch((e: unknown) => console.error("[studied-u] importing quiz packs failed", e));
        }
      })()
        .catch((e: unknown) => console.error("[studied-u] full scan / stats init failed", e))
        .finally(() => this.scanDone());
      this.widget.schedule();
      if (this.settings.openOnStartup) void this.activateView();
      else this.updateChrome();
    });
  }

  override onunload(): void {
    this.stats?.queue.stop();
    this.loop?.changes.cancel();
    this.widget?.cancel();
    this.packs?.cancel();
    this.music?.dispose();
    document.body.classList.remove(ACTIVE_CLASS);
  }

  /** The language setting from settings.json ("auto" = Obsidian's language). */
  async loadLanguage(): Promise<void> {
    let setting: string | undefined;
    try {
      const shared = await this.data.loadShared();
      setting = shared.language;
      setSubjectLangs(shared.subjects);
    } catch (e) {
      console.warn("[studied-u] language setting unreadable", e);
    }
    setLang(resolveLang(setting, getLanguage()));
  }

  applyLanguage(setting: LangSetting): void {
    setLang(resolveLang(setting, getLanguage()));
    // After the settings page has its answer, the open views mount again in the new language.
    window.setTimeout(() => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        if (leaf.view instanceof StudiedUView) void leaf.view.remount();
      }
    }, 0);
  }

  private makeStatsPipeline(): StatsPipeline & { tasks: TaskService } {
    return createStatsPipeline({
      data: this.data,
      scanner: this.scanner,
      router: this.ai.router,
      isMain: () => this.settings.isMainDevice,
      studio: {
        available: () => this.ai.gemini.available(),
        speak: (turns, voices) => this.ai.gemini.speak(turns, voices),
        saveAudio: (path, bytes) => this.data.storage.writeBinary(path, bytes),
      },
      moreHandlers: () => ({ [RESOLVE_SCOPE_JOB]: resolveScopeHandler(this), [WRAPUP_FOCUS_JOB]: wrapupFocusHandler(this), [EXAM_ANALYSIS_JOB]: this.exams.handler() }),
      onAccepted: (file) => {
        this.loop.scheduleImport(500);
        void this.loop.generateForNote(file).catch((e: unknown) => console.warn("[studied-u] queueing task generation failed", e));
      },
    });
  }

  private registerStatsCommands(): void {
    const mainOnly = (): boolean => {
      if (this.settings.isMainDevice) return true;
      new Notice(tr("Studied.u: only the main device extracts stats (plugin settings → Main device)."));
      return false;
    };
    this.addCommand({
      id: "extract-current-note",
      name: tr("Extract stats from the current note"),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking && mainOnly())
          void (async () => {
            await this.scanner.scanFile(file);
            const n = (await this.stats.candidates(file.path)).length;
            if (!n) return void new Notice(tr("Studied.u: no new blocks in this note."));
            await this.stats.queueExtract(file.path, false);
            new Notice(tr("Studied.u: extracting {n} blocks of {basename} in the background.", { n, basename: file.basename }));
          })();
        return true;
      },
    });
    this.addCommand({
      id: "extract-all",
      name: tr("Extract stats from all notes (background)"),
      callback: async () => {
        if (!mainOnly()) return;
        const n = await this.stats.extractAll();
        const wait = this.stats.queue.snapshot().waitingUntil;
        new Notice(tr("Studied.u: {n} notes queued for extraction{1}.", { n, "1": wait ? tr(" (waits for off-peak until {time})", { time: new Date(wait).toLocaleTimeString(locale()) }) : "" }));
      },
    });
    this.addCommand({
      id: "regroup-topics",
      name: tr("Regroup topics"),
      callback: async () => {
        if (!mainOnly()) return;
        const n = await this.stats.regroupAll();
        new Notice(tr("Studied.u: {n} Lernbereiche queued for regrouping.", { n }));
      },
    });
    this.addCommand({
      id: "job-status",
      name: tr("Show background job status"),
      callback: () => {
        const s = this.stats.queue.snapshot();
        const failed = s.jobs.filter((j) => j.status === "failed").map((j) => `${j.label}: ${j.error ?? ""}`);
        new Notice(
          tr("Studied.u jobs: {running}{queued} queued, {failed} failed, {done} done", {
            running: s.running ? tr("running “{label}”, ", { label: s.running.label }) : "",
            queued: s.queued,
            failed: s.failed,
            done: s.done,
          }) +
            (s.waitingUntil ? tr("; waiting until {time}", { time: new Date(s.waitingUntil).toLocaleString(locale()) }) : "") +
            (failed.length ? `\n${failed.slice(0, 3).join("\n")}` : ""),
          10_000,
        );
      },
    });
    this.addCommand({
      id: "remove-all-ids",
      name: tr("Remove all stat IDs (^su-…) from the vault"),
      callback: () => void removeAllAnchorsCommand(this.app, this.settings.isMainDevice),
    });
    if (this.settings.devMode)
      this.addCommand({
        id: "dev-load-recorded-proposals",
        name: "Dev: load recorded proposals",
        callback: () => {
          if (!mainOnly()) return;
          const w = window as Window & { __suDevProposals?: unknown };
          w.__suDevProposals = { status: "running" };
          void loadRecordedProposals(this.app, this.stats)
            .then((result) => {
              w.__suDevProposals = { status: "done", result };
              const ok = result.filter((r) => !r.error);
              new Notice(`Studied.u dev: ${ok.reduce((n, r) => n + (r.stats ?? 0), 0)} proposals for ${ok.length} notes loaded (${result.length - ok.length} failed).`);
            })
            .catch((e: unknown) => {
              w.__suDevProposals = { status: "error", error: String(e) };
              new Notice(`Studied.u dev: ${String(e)}`);
            });
        },
      });
    if (this.settings.devMode)
      this.addCommand({
        id: "dev-link-quizzes",
        name: "Dev: create stats for the label quizzes and link them",
        callback: () => {
          if (!mainOnly()) return;
          const w = window as Window & { __suDevQuizzes?: unknown };
          w.__suDevQuizzes = { status: "running" };
          void linkQuizStats(this.scanner, this.stats)
            .then(async (result) => {
              const imported = await this.loop.importTasks();
              w.__suDevQuizzes = { status: "done", result, imported };
              new Notice(`Studied.u dev: ${result.filter((r) => r.stat).length} quiz stats linked.`);
            })
            .catch((e: unknown) => {
              w.__suDevQuizzes = { status: "error", error: String(e) };
              new Notice(`Studied.u dev: ${String(e)}`);
            });
        },
      });
    if (this.settings.devMode)
      this.addCommand({
        id: "dev-accept-current-note",
        name: "Dev: accept all proposals of the current note",
        checkCallback: (checking) => {
          const file = this.app.workspace.getActiveFile();
          if (!file) return false;
          if (!checking && mainOnly())
            void this.stats.accept(file.path).then((r) => new Notice(`Studied.u: ${r.created.length} stats created, ${r.stale.length} stale proposals.`));
          return true;
        },
      });
  }

  async loadSettings(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<StudiedUSettings> | null) };
    const folder = validateDataFolder(String(this.settings.dataFolder ?? ""));
    this.settings.dataFolder = folder.ok ? folder.path : DEFAULT_SETTINGS.dataFolder;
    this.wasMain = this.settings.isMainDevice;
  }

  async saveSettings(): Promise<void> {
    const becameMain = this.settings.isMainDevice && !this.wasMain;
    this.wasMain = this.settings.isMainDevice;
    await this.saveData(this.settings);
    // e.g. "pretend today is" changed: Home's TO-DO's / streak / calendar follow, and the widget's file.
    this.loop?.changes.trigger();
    this.widget?.schedule();
    if (this.data && this.data.storage.root !== this.settings.dataFolder) {
      this.data = createDataLayer(this.app, this.settings, this.clock);
      void this.loop.resetCache();
      if (this.stats) {
        this.stats.queue.stop();
        this.stats = this.makeStatsPipeline();
        void this.stats.init();
      }
    } else if (becameMain && this.stats) {
      // The main role moved here: start from the stats the previous main device wrote, never from our old copy.
      await this.stats.refresh();
      this.stats.queue.kick();
    }
  }

  /** The tab of a note opened from the app, until Android back closes it again. */
  private noteLeaf: WorkspaceLeaf | null = null;

  /** Opens a note from the app. In its own tab: it has no history, so the first back reaches returnFromNote. */
  async openNote(link: string): Promise<void> {
    await this.app.workspace.openLinkText(link, "", "tab");
    this.noteLeaf = this.app.workspace.getMostRecentLeaf();
  }

  /** Back in that note: close it and show the app. Without this the back press ended in "press again to exit". */
  private returnFromNote(): boolean {
    const leaf = this.noteLeaf;
    this.noteLeaf = null;
    if (!leaf || leaf !== this.app.workspace.getMostRecentLeaf()) return false;
    leaf.detach();
    void this.activateView();
    return true;
  }

  /** Opens (or reveals) the Studied.u tab in the main area and returns its view. */
  async activateView(): Promise<StudiedUView> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await leaf.loadIfDeferred();
    await workspace.revealLeaf(leaf);
    workspace.setActiveLeaf(leaf, { focus: true });
    this.updateChrome();
    if (!(leaf.view instanceof StudiedUView)) throw new Error("[studied-u] the Studied.u leaf has no view");
    return leaf.view;
  }

  /**
   * Switches the app to a page, opening the view first if needed. Used by the UI and by tests via CDP:
   * app.plugins.plugins['studied-u'].navigate('calendar', { event: 'exam-informatik-systeme' })
   */
  async navigate(route: string, params: RouteParams = {}): Promise<string> {
    if (!isRoute(route)) throw new Error(`[studied-u] unknown route "${route}" (known: ${ROUTES.join(", ")})`);
    const view = await this.activateView();
    view.router.navigate(route, params);
    return route;
  }

  /**
   * Leaves Studied.u for the rest of Obsidian: switches to the most recently used other tab of the main area, or
   * opens an empty tab if Studied.u is the only one. The Studied.u tab stays open (ribbon/command bring it back).
   */
  leave(): void {
    const { workspace } = this.app;
    let target: WorkspaceLeaf | null = null;
    let targetTime = -1;
    workspace.iterateRootLeaves((leaf) => {
      if (leaf.view.getViewType() === VIEW_TYPE) return;
      // activeTime is not in the public typings; it is what Obsidian itself uses to order recent leaves.
      const time = (leaf as WorkspaceLeaf & { activeTime?: number }).activeTime ?? 0;
      if (time > targetTime) {
        target = leaf;
        targetTime = time;
      }
    });
    const leaf: WorkspaceLeaf = target ?? workspace.getLeaf("tab");
    workspace.setActiveLeaf(leaf, { focus: true });
    this.updateChrome();
  }

  /** Opens Obsidian's settings on the Studied.u tab (internal API, the same call community plugins use). */
  openSettingsTab(): void {
    const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    if (!setting) return;
    setting.open();
    setting.openTabById(this.manifest.id);
  }

  private updateChrome(): void {
    const leaf = this.app.workspace.getMostRecentLeaf();
    document.body.classList.toggle(ACTIVE_CLASS, leaf?.view.getViewType() === VIEW_TYPE);
  }
}
