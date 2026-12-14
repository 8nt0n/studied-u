// Notes → atomic stats, end to end (plan §3.3, §3.4): reconcile scan results with stats.json, queue AI jobs
// (extract per note, verify changed anchored blocks, group per Lernbereich), keep proposals in the Review inbox,
// and accept/reject them. Pure: the vault side (scanned notes, anchor writing) and the router are injected.
// Everything that writes (stats.json, topics.json, inbox, anchors, jobs) only happens on the main device.

import type { AIRouter } from "../ai/router";
import { AnchorPlacementError } from "../anchors/placement";
import { nextDeepSeekOffPeak } from "../ai/pricing";
import { type Clock, isoTimestamp, systemClock } from "../clock";
import { cardKeys } from "../import/cards";
import type { TopicOverrideEvent } from "../model/log";
import type { AtomicStat } from "../model/stat";
import type { Block, NoteBlocks } from "../scan/blocks";
import { reconcile, type ReconcileAction, type ReconcileResult } from "../scan/reconcile";
import type { StorageAdapter } from "../storage/adapter";
import { readMergedLog } from "../storage/log";
import type { SubjectIndex } from "../subjects";
import { JobQueue, type JobRecord, type QueueOptions } from "../jobs/queue";
import {
  editProposal,
  emptyInbox,
  InboxStore,
  type InboxNote,
  markAccepted,
  mergeExtraction,
  type ProposedCardLink,
  type ProposedStat,
  proposalFromBlock,
  rejectBlock,
  skipHashes,
} from "./inbox";
import { AiJobError, deckTopicNames, type ExtractCard, type ExtractionRun, outlineFromBlocks, runExtraction, runGrouping, runVerify } from "./jobs";
import { sameSkill } from "../exams/skills";
import { NotMainDeviceError, StatsConflictError, StatsStore } from "./store";
import { effectiveTopics, existingPaths, TopicsStore, TOPIC_SEP, type TopicAssignment } from "./topics";
import { tr } from "../i18n";

export interface AnchorWriter {
  /** Writes a new anchor for an unanchored block and returns it ("su-xxxxxx"). Main device only. */
  write(block: Block, taken: ReadonlySet<string>): Promise<string>;
  /** Gives a copied block its own anchor (reconcile "duplicate"). Returns the new anchor. */
  reanchor(action: Extract<ReconcileAction, { type: "duplicate" }>, taken: ReadonlySet<string>): Promise<string>;
  /** Appends lines to Skills.md under the subject's heading, each with a new anchor (plan §7.3). */
  appendSkills?(lines: readonly { subjectName: string; text: string }[], taken: ReadonlySet<string>): Promise<{ file: string; anchor: string; hash: string }[]>;
}

export interface PipelineOptions {
  storage: StorageAdapter;
  deviceId: string;
  router: Pick<AIRouter, "generateJSON">;
  /** Scanned notes by path (VaultScanner.notes); must be current when a job runs. */
  notes: () => ReadonlyMap<string, NoteBlocks>;
  subjects: () => SubjectIndex | null;
  anchors: AnchorWriter;
  isMain: () => boolean;
  /** Notes that are only read for anchors (Studied.u/Skills.md): never extraction candidates. */
  isAnchorOnly?: (path: string) => boolean;
  /** Whether bulk jobs wait for DeepSeek off-peak (settings.ai.deferBulkOffPeak AND a DeepSeek key is set). */
  deferBulk?: () => boolean | Promise<boolean>;
  clock?: Clock;
  random?: () => number;
  schedule?: QueueOptions["schedule"];
  /** Max block text per extraction request (long notes are split). */
  maxChunkChars?: number;
  /** Shorter blocks are no candidates (as in reconcile). Default 8. */
  minCandidateChars?: number;
  /** Extraction after an edit waits until the note was left alone this long. Default EXTRACT_IDLE_MS. */
  extractIdleMs?: number;
  /** More job kinds on the same queue (core/tasks TaskService.handlers(): generate_tasks, explain). */
  extraHandlers?: QueueOptions["handlers"] | (() => QueueOptions["handlers"]);
}

export interface AcceptResult {
  created: AtomicStat[];
  /** Proposals whose block changed or vanished since extraction (dropped; the note is extracted again). */
  stale: string[];
  /**
   * Proposals kept in the inbox because the note changed while accepting (the anchor could not be placed safely;
   * the note was re-scanned, so accepting again works).
   */
  retry: string[];
  /** The note's path when the inbox was found under an old path (renamed/moved note) and moved there. */
  file: string;
}

/** Extraction after an edit waits until the note was left alone this long (no half-typed lines to the AI). */
export const EXTRACT_IDLE_MS = 10 * 60_000;

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export class StatsPipeline {
  readonly stats: StatsStore;
  readonly topics: TopicsStore;
  readonly inbox: InboxStore;
  readonly queue: JobQueue;
  private readonly clock: Clock;
  private lock: Promise<unknown> = Promise.resolve();

  constructor(private readonly o: PipelineOptions) {
    this.clock = o.clock ?? systemClock;
    this.stats = new StatsStore(o.storage, o.isMain);
    this.topics = new TopicsStore(o.storage, o.isMain);
    this.inbox = new InboxStore(o.storage, o.isMain);
    this.queue = new JobQueue({
      storage: o.storage,
      deviceId: o.deviceId,
      clock: this.clock,
      ...(o.schedule ? { schedule: o.schedule } : {}),
      canRun: o.isMain,
      deferUntil: async (job, now) => {
        if (!job.bulk || !(await o.deferBulk?.())) return null;
        const t = nextDeepSeekOffPeak(now);
        return t.getTime() > now.getTime() ? t : null;
      },
      handlers: {
        extract: (j) => this.exclusive(() => this.runExtract(j)),
        verify: (j) => this.exclusive(() => this.runVerifyJob(j)),
        group: (j) => this.exclusive(() => this.runGroup(j)),
        ...(typeof o.extraHandlers === "function" ? o.extraHandlers() : (o.extraHandlers ?? {})),
      },
    });
  }

  /**
   * Why stats.json / topics.json could not be read by init() (e.g. SchemaVersionError: written by a newer plugin
   * version); null = fine. While set, the queue doesn't run (its jobs would only fail on the same files).
   */
  loadError: Error | null = null;

  /** Loads the stores and the queue. A store that can't be read doesn't throw: see `loadError`. */
  async init(): Promise<void> {
    try {
      await this.stats.load();
      await this.topics.load();
      this.loadError = null;
    } catch (e) {
      this.loadError = e instanceof Error ? e : new Error(String(e));
    }
    await this.queue.load();
    if (!this.loadError && this.o.isMain()) this.queue.kick();
  }

  /**
   * Re-reads stats.json/topics.json if they changed on disk (a sync landed, another device was main before). Runs
   * before every pipeline operation, on a vault "modify" of the data files and when this device becomes main, so
   * nothing is computed from (or written over) an outdated copy.
   */
  refresh(): Promise<void> {
    return this.exclusive(async () => undefined);
  }

  private async refreshStores(): Promise<void> {
    try {
      await this.stats.refresh();
    } catch (e) {
      if (!(e instanceof StatsConflictError)) throw e;
      // Our unsaved stats reuse ids the disk version has: the disk wins. Their anchors are in the notes, so reconcile
      // sees them as untracked and they are extracted again.
      console.warn("[studied-u] dropping unsaved stats that conflict with stats.json on disk", e.ids);
      await this.stats.load();
    }
    await this.topics.refresh();
  }

  /** Runs `fn` after every earlier pipeline operation (stats/inbox edits never interleave), on fresh store data. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(async () => {
      await this.refreshStores();
      return fn();
    });
    this.lock = run.catch(() => undefined);
    return run;
  }

  private allBlocks(): Block[] {
    return [...this.o.notes().values()].flatMap((n) => n.blocks);
  }

  private where(path: string): { subject: string; area: string | null; subjectName: string; areaName: string | null } | null {
    const idx = this.o.subjects();
    const c = idx?.classify(path);
    if (!idx || !c || c.kind !== "subject") return null;
    const s = idx.byId(c.subject);
    const a = c.area ? s?.areas.find((x) => x.id === c.area) : undefined;
    return { subject: c.subject, area: c.area ?? null, subjectName: s?.name ?? c.subject, areaName: a?.name ?? null };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Reconcile

  /**
   * Compares stats.json with all scanned blocks, applies status/file changes and saves (main device only), gives
   * copied blocks their own anchor, and queues a verify job per changed anchor. On other devices it only computes.
   */
  reconcileAll(): Promise<ReconcileResult> {
    return this.exclusive(async () => {
      await this.stats.all();
      let r = this.reconcileNow();
      if (!this.o.isMain()) return r;
      const dups = r.actions.filter((a): a is Extract<ReconcileAction, { type: "duplicate" }> => a.type === "duplicate");
      for (const d of dups) {
        try {
          await this.o.anchors.reanchor(d, this.takenAnchors());
        } catch (e) {
          console.warn("[studied-u] could not re-anchor a copied block", d.block.file, e);
        }
      }
      if (dups.length) r = this.reconcileNow();
      await this.stats.applyReconcile(r.actions);
      await this.refreshPlaces();
      await this.stats.save();
      const check = new Set(this.stats.stats.filter((s) => s.status === "check").map((s) => s.anchor));
      for (const anchor of check) await this.queue.enqueue({ kind: "verify", key: `verify:${anchor}`, label: tr("Check ^{anchor}", { anchor }), payload: { anchor } });
      return r;
    });
  }

  private reconcileNow(): ReconcileResult {
    const isAnchorOnly = this.o.isAnchorOnly ?? (() => false);
    return reconcile(this.stats.stats, this.allBlocks(), {
      extractable: (b) => !isAnchorOnly(b.file),
      ...(this.o.minCandidateChars !== undefined ? { minCandidateChars: this.o.minCandidateChars } : {}),
    });
  }

  /** Keeps the cached subject/area of every stat in line with its file. */
  private async refreshPlaces(): Promise<void> {
    for (const s of this.stats.stats) {
      const w = this.where(s.file);
      if (w && (s.subject !== w.subject || (s.area ?? null) !== w.area)) await this.stats.update(s.id, { subject: w.subject, area: w.area ?? undefined });
    }
  }

  private takenAnchors(): Set<string> {
    const out = new Set(this.stats.stats.map((s) => s.anchor));
    for (const b of this.allBlocks()) if (b.anchor) out.add(b.anchor);
    return out;
  }

  /** Called with the paths of a debounced re-scan: reconcile, then queue extraction for notes with new blocks. */
  async onNotesChanged(paths: readonly string[]): Promise<void> {
    if (!this.o.isMain()) return;
    await this.reconcileAll();
    // Wait until the note is left alone: extracting while it is being written sends half-typed lines.
    const idle = this.o.extractIdleMs ?? EXTRACT_IDLE_MS;
    for (const p of paths) if ((await this.candidates(p)).length) await this.queueExtract(p, false, idle);
  }

  /** Queues extraction for every note with new candidate blocks (bulk: may wait for off-peak). Returns the count. */
  async extractAll(): Promise<number> {
    if (!this.o.isMain()) return 0;
    await this.reconcileAll();
    let n = 0;
    for (const p of [...this.o.notes().keys()].sort())
      if ((await this.candidates(p)).length) {
        await this.queueExtract(p, true);
        n++;
      }
    return n;
  }

  /**
   * A note or folder was renamed/moved: its Review inbox (pending proposals, user edits, rejected/empty memory) moves
   * with it, so nothing is extracted again. Returns the number of inbox files moved. Main device only (no-op else).
   */
  renamePath(from: string, to: string): Promise<number> {
    return this.exclusive(async () => {
      if (!this.o.isMain() || from === to) return 0;
      let n = 0;
      for (const note of await this.inbox.list(true)) {
        if (note.file !== from && !note.file.startsWith(`${from}/`)) continue;
        await this.inbox.move(note.file, to + note.file.slice(from.length));
        n++;
      }
      return n;
    });
  }

  /**
   * Where the blocks of an inbox note went when its path is no longer scanned (renamed/moved while this device was
   * not running, e.g. on another device): the scanned note that has the most of its block hashes.
   */
  private relocation(note: InboxNote): string | null {
    const want = new Set(note.blocks.map((b) => b.hash));
    if (!want.size) return null;
    let best: string | null = null;
    let hits = 0;
    for (const [path, n] of this.o.notes()) {
      if (path === note.file) continue;
      const h = n.blocks.filter((b) => want.has(b.hash)).length;
      if (h > hits) [best, hits] = [path, h];
    }
    return best;
  }

  /**
   * The inbox of `file`; if that path is no longer scanned (renamed/moved), the inbox is moved to where its blocks
   * are now (main device) instead of every proposal being declared stale.
   */
  private async inboxFor(file: string): Promise<InboxNote | null> {
    const note = await this.inbox.get(file);
    if (!note || this.o.notes().has(file) || !this.o.isMain()) return note;
    const to = this.relocation(note);
    return to ? ((await this.inbox.move(file, to)) ?? note) : note;
  }

  queueExtract(path: string, bulk: boolean, delayMs?: number): Promise<JobRecord> {
    return this.queue.enqueue({ kind: "extract", key: `extract:${path}`, label: tr("Extract {pop}", { pop: path.split("/").pop() }), payload: { file: path }, bulk, ...(delayMs ? { delayMs } : {}) });
  }

  /**
   * Blocks of a note the AI should look at: unanchored non-card blocks, plus anchored blocks no stat knows (a
   * re-anchored copy, an accept that crashed half-way), minus pending proposals and blocks seen before.
   */
  async candidates(path: string): Promise<Block[]> {
    const note = this.o.notes().get(path);
    if (!note || this.o.isAnchorOnly?.(path) || !this.where(path)) return [];
    const skip = skipHashes(await this.inbox.get(path));
    const known = new Set(this.stats.stats.map((s) => s.anchor));
    const min = this.o.minCandidateChars ?? 8;
    return note.blocks.filter((b) => !b.flashcard && b.text.length >= min && !skip.has(b.hash) && (b.anchor ? !known.has(b.anchor) : !b.foreignId));
  }

  // -------------------------------------------------------------------------------------------------------------
  // Jobs

  private async runExtract(job: JobRecord): Promise<void> {
    const file = String(job.payload.file ?? "");
    const note = this.o.notes().get(file);
    const w = this.where(file);
    if (!note || !w) return;
    const blocks = await this.candidates(file);
    if (!blocks.length) return;
    const prev = (await this.inbox.get(file)) ?? emptyInbox(file, w.subject, w.area);
    const linked = new Set([...Object.keys(this.stats.cardLinks), ...prev.cardLinks.map((l) => l.card)]);
    const keys = cardKeys(file, note.cards);
    const cards: ExtractCard[] = note.cards
      .map((c, i) => ({ key: keys[i], question: c.question, answer: c.answer }))
      .filter((c) => !linked.has(c.key));
    const existing = this.stats.byFile(file).filter((s) => s.status === "active" || s.status === "check");
    let run: Pick<ExtractionRun, "sent" | "stats" | "cardLinks" | "warnings">;
    try {
      run = await runExtraction(
        this.o.router,
        { file, subject: w.subjectName, area: w.areaName, blocks, outline: outlineFromBlocks(note.blocks), existing, cards },
        { subjectId: w.subject, consolidate: true, ...(this.o.maxChunkChars ? { maxChunkChars: this.o.maxChunkChars } : {}) },
      );
    } catch (e) {
      // "Nothing to learn here" (exercise sheet, images only) is an answer: remember the blocks as seen so the same
      // text is not sent again, and end the job normally instead of as a failure.
      if (!(e instanceof AiJobError) || e.result.ok || e.result.reason !== "declined") throw e;
      run = { sent: blocks, stats: new Map(), cardLinks: [], warnings: [`declined: ${e.result.detail}`] };
    }
    if (run.warnings.length) console.warn(`[studied-u] extraction of ${file}:`, run.warnings);
    const merged = mergeExtraction(
      { ...prev, subject: w.subject, area: w.area },
      { sent: run.sent, stats: run.stats, cardLinks: run.cardLinks, current: new Set(note.blocks.map((b) => b.hash)), at: isoTimestamp(this.clock.now()) },
    );
    await this.inbox.put(merged);
  }

  private findByAnchor(anchor: string): Block | undefined {
    return this.allBlocks().find((b) => b.anchor === anchor);
  }

  private async runVerifyJob(job: JobRecord): Promise<void> {
    const anchor = String(job.payload.anchor ?? "");
    const block = this.findByAnchor(anchor);
    const stats = this.stats.byAnchor(anchor).filter((s) => s.status === "check");
    if (!block || !stats.length) return;
    const active = (s: AtomicStat) => this.stats.update(s.id, { status: "active", sourceHash: block.hash, orphanReason: undefined });
    // Edited back to the checked text: nothing to ask.
    const pendingAi = stats.filter((s) => s.sourceHash !== block.hash);
    for (const s of stats) if (s.sourceHash === block.hash) await active(s);
    if (pendingAi.length) {
      const w = this.where(block.file);
      const { decisions, add } = await runVerify(this.o.router, block, pendingAi, w?.subject);
      for (const d of decisions) {
        if (d.action === "keep") await this.stats.update(d.statId, { status: "active", sourceHash: block.hash, orphanReason: undefined });
        else if (d.action === "reword") await this.stats.update(d.statId, { status: "active", sourceHash: block.hash, text: d.text!, orphanReason: undefined });
        else await this.stats.update(d.statId, { status: "orphaned", orphanReason: "verify", sourceHash: block.hash });
      }
      if (add.length && w) {
        const prev = (await this.inbox.get(block.file)) ?? emptyInbox(block.file, w.subject, w.area);
        const others = prev.blocks.filter((b) => b.anchor !== anchor);
        await this.inbox.put({ ...prev, blocks: [...others, proposalFromBlock(block, add)].sort((a, b) => a.startLine - b.startLine), updated: isoTimestamp(this.clock.now()) });
      }
    }
    await this.stats.save();
  }

  /** Lernbereiche that have stats: subject → area (null = directly in the subject folder). */
  areasWithStats(): { subject: string; area: string | null }[] {
    const seen = new Map<string, { subject: string; area: string | null }>();
    for (const s of this.stats.stats) if (s.subject) seen.set(`${s.subject}/${s.area ?? ""}`, { subject: s.subject, area: s.area ?? null });
    return [...seen.values()];
  }

  /** Queues grouping of one Lernbereich: "new" = only stats without a topic, "all" = regroup everything. */
  queueGroup(subject: string, area: string | null, mode: "new" | "all", bulk = mode === "all"): Promise<JobRecord> {
    return this.queue.enqueue({
      kind: "group",
      key: `group:${subject}/${area ?? ""}:${mode}`,
      label: `${mode === "all" ? "Regroup" : "Group"} ${area ?? subject}`,
      payload: { subject, area, mode },
      bulk,
    });
  }

  /** "Regroup" (plan §3.4): every Lernbereich with stats, from scratch. History is untouched (it sits on the stats). */
  async regroupAll(): Promise<number> {
    const areas = this.areasWithStats();
    for (const a of areas) await this.queueGroup(a.subject, a.area, "all");
    return areas.length;
  }

  private async runGroup(job: JobRecord): Promise<void> {
    const subject = String(job.payload.subject);
    const area = (job.payload.area as string | null) ?? null;
    const mode = job.payload.mode === "all" ? "all" : "new";
    const file = await this.topics.get();
    const inArea = this.stats.stats.filter((s) => s.subject === subject && (s.area ?? null) === area && s.status !== "archived");
    const todo = mode === "all" ? inArea : inArea.filter((s) => !file.assignments[s.id]);
    if (!todo.length) return;
    const idx = this.o.subjects();
    const subj = idx?.byId(subject);
    const areaName = area ? (subj?.areas.find((a) => a.id === area)?.name ?? area) : null;
    const decks = [...this.o.notes().values()]
      .filter((n) => {
        const w = this.where(n.path);
        return w?.subject === subject && w.area === area;
      })
      .flatMap((n) => n.cards.map((c) => c.deck));
    const preferred = [...deckTopicNames(decks), ...(mode === "new" ? existingPaths(file, subject, area).map((p) => p.join(TOPIC_SEP)) : [])];
    const { paths } = await runGrouping(
      this.o.router,
      { subject: subj?.name ?? subject, area: areaName, preferred, stats: todo.map((s) => ({ id: s.id, text: s.text, file: s.file })) },
      subject,
    );
    await this.topics.setGroup(subject, area, paths, isoTimestamp(this.clock.now()), mode === "all");
  }

  /**
   * AI topics with the user's `topic_override` events on top (in time order). Without `overrides` they are read from
   * the merged logs of all devices.
   */
  async effectiveTopics(overrides?: readonly Pick<TopicOverrideEvent, "stat" | "topic">[]): Promise<Record<string, TopicAssignment>> {
    const ov = overrides ?? (await readMergedLog(this.o.storage)).events.filter((e): e is TopicOverrideEvent & { device: string } => e.ev === "topic_override");
    return effectiveTopics(await this.topics.get(), ov);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Review inbox

  private newStatId(taken: Set<string>, preferred?: string): string {
    if (preferred && !taken.has(preferred)) {
      taken.add(preferred);
      return preferred;
    }
    const rnd = this.o.random ?? Math.random;
    for (;;) {
      let id = "";
      for (let i = 0; i < 6; i++) id += ID_ALPHABET[Math.floor(rnd() * ID_ALPHABET.length) % ID_ALPHABET.length];
      if (!taken.has(id)) {
        taken.add(id);
        return id;
      }
    }
  }

  /**
   * Accepts pending proposals of a note (all, or the given block hashes): writes anchors (main device only), creates
   * the stats, writes card links, removes the proposals from the inbox and queues topic grouping.
   */
  accept(file: string, hashes?: readonly string[]): Promise<AcceptResult> {
    return this.exclusive(async () => {
      const out: AcceptResult = { created: [], stale: [], retry: [], file };
      const note = await this.inboxFor(file);
      if (!note) return out;
      file = out.file = note.file;
      const want = note.blocks.filter((b) => !hashes || hashes.includes(b.hash));
      const ids = new Map<string, string[]>();
      const taken = this.stats.takenIds();
      const now = isoTimestamp(this.clock.now());
      let inbox: InboxNote = note;
      for (const p of want) {
        // Line numbers may be outdated (earlier anchors added lines): find the block by text hash.
        const block = this.o
          .notes()
          .get(file)
          ?.blocks.find((b) => b.hash === p.hash && !b.flashcard && (p.anchor ? b.anchor === p.anchor : b.anchor ? !this.stats.byAnchor(b.anchor).length : !b.foreignId));
        if (!block) {
          out.stale.push(p.hash);
          inbox = { ...inbox, blocks: inbox.blocks.filter((b) => b.hash !== p.hash) };
          continue;
        }
        let anchor = block.anchor;
        if (!anchor) {
          try {
            anchor = await this.o.anchors.write(block, this.takenAnchors());
          } catch (e) {
            if (!(e instanceof AnchorPlacementError)) throw e;
            // The note changed since the scan: keep the proposal (and the user's edits) for the next accept.
            console.warn(`[studied-u] could not place an anchor in ${file}, keeping the proposal`, e.message);
            out.retry.push(p.hash);
            continue;
          }
        }
        const anchorId = anchor;
        const w = this.where(file);
        const created = p.stats.map((s, i): AtomicStat => {
          const st: AtomicStat = {
            id: this.newStatId(taken, i === 0 ? anchorId.replace(/^su-/, "") : undefined),
            anchor: anchorId,
            file,
            text: s.text,
            kind: s.kind,
            tier: s.tier,
            sourceHash: block.hash,
            status: "active",
            created: now,
          };
          if (w) st.subject = w.subject;
          if (w?.area) st.area = w.area;
          return st;
        });
        await this.stats.add(created);
        // Save after every block: the anchor is in the note now, stats.json must know it.
        await this.stats.save();
        ids.set(p.hash, created.map((c) => c.id));
        out.created.push(...created);
      }
      const { note: rest, links } = markAccepted(inbox, ids);
      for (const [card, statIds] of links) await this.stats.linkCard(card, statIds);
      await this.stats.save();
      await this.inbox.put(rest);
      if (out.stale.length) await this.queueExtract(file, false);
      const w = this.where(file);
      if (w && out.created.length) await this.queueGroup(w.subject, w.area, "new", false);
      return out;
    });
  }

  /**
   * Skill weaknesses no note teaches become stats of kind "skill", anchored in Skills.md (main device only). A skill
   * the subject already has (same or nearly the same text, `sameSkill`) is reused. Returns the stats in the order of `items`.
   */
  addSkills(items: readonly { subject: string; subjectName: string; text: string }[]): Promise<AtomicStat[]> {
    return this.exclusive(async () => {
      if (!this.o.isMain()) throw new NotMainDeviceError("skill stats");
      const known = this.stats.stats.filter((s) => s.kind === "skill");
      const twin = (a: { subject: string; text: string }, b: { subject?: string | undefined; text: string }) => a.subject === b.subject && sameSkill(a.text, b.text);
      const fresh = items.filter((it, n) => !known.some((s) => twin(it, s)) && items.findIndex((x) => twin(it, x)) === n);
      if (fresh.length) {
        if (!this.o.anchors.appendSkills) throw new Error("[studied-u] no Skills.md writer");
        const written = await this.o.anchors.appendSkills(fresh, this.takenAnchors());
        const taken = this.stats.takenIds();
        const now = isoTimestamp(this.clock.now());
        const made = fresh.map((it, n): AtomicStat => {
          const w = written[n];
          return { id: this.newStatId(taken, w.anchor.replace(/^su-/, "")), anchor: w.anchor, file: w.file, text: it.text, kind: "skill", tier: "core", sourceHash: w.hash, status: "active", created: now, subject: it.subject };
        });
        await this.stats.add(made);
        await this.stats.save();
        known.push(...made);
      }
      return items.map((it) => known.find((s) => twin(it, s))!);
    });
  }

  reject(file: string, hash: string): Promise<void> {
    return this.exclusive(async () => {
      const note = await this.inboxFor(file);
      if (note) await this.inbox.put(rejectBlock(note, hash));
    });
  }

  /**
   * Puts an extraction result computed elsewhere (dev: recorded replays, src/obsidian/dev-proposals.ts) into the
   * note's inbox, matching blocks by text hash against the current scan. Blocks the scan doesn't have are counted in
   * `missing` and dropped, as are card links that only point at them. Main device only.
   */
  importProposals(file: string, run: Pick<ExtractionRun, "sent" | "stats" | "cardLinks">): Promise<{ matched: number; missing: number; stats: number }> {
    return this.exclusive(async () => {
      const note = this.o.notes().get(file);
      const w = this.where(file);
      if (!note || !w) throw new Error(`[studied-u] ${file} is not a scanned subject note`);
      const byHash = new Map(note.blocks.filter((b) => !b.flashcard).map((b) => [b.hash, b]));
      const sent = run.sent.map((b) => byHash.get(b.hash)).filter((b): b is Block => !!b);
      const ok = new Set(sent.map((b) => b.hash));
      const stats = new Map([...run.stats].filter(([h]) => ok.has(h)));
      const cardLinks: ProposedCardLink[] = run.cardLinks
        .map((l) => ({ ...l, proposed: l.proposed.filter((x) => ok.has(x.block)) }))
        .filter((l) => l.existing.length || l.proposed.length);
      const prev = (await this.inbox.get(file)) ?? emptyInbox(file, w.subject, w.area);
      const merged = mergeExtraction(
        { ...prev, subject: w.subject, area: w.area },
        { sent, stats, cardLinks, current: new Set(note.blocks.map((b) => b.hash)), at: isoTimestamp(this.clock.now()) },
      );
      await this.inbox.put(merged);
      return { matched: sent.length, missing: run.sent.length - sent.length, stats: [...stats.values()].reduce((n, s) => n + s.length, 0) };
    });
  }

  edit(file: string, hash: string, stats: ProposedStat[]): Promise<void> {
    return this.exclusive(async () => {
      const note = await this.inboxFor(file);
      if (note) await this.inbox.put(editProposal(note, hash, stats));
    });
  }
}
