// Vault scanner (plan §3.3 step 1): turns subject notes into blocks (src/core/scan/blocks.ts) from Obsidian's
// metadataCache (sections, listItems, headings, frontmatter tags) + vault.cachedRead, keeps them per file, and
// re-scans changed notes debounced. Reconciling against the stats is pure (src/core/scan/reconcile.ts).
// Read-only except `writeAnchor` / `reanchorDuplicate`, which only the main device may call.

import { addSkillLines, SKILLS_NOTE } from "../core/exams/skills";
import { normalizeAnswer } from "../core/tasks/text";
import { type App, type CachedMetadata, parseFrontMatterTags, type Plugin, type TAbstractFile, type TFile, TFolder } from "obsidian";
import { generateAnchorId } from "../core/anchors/anchor-id";
import { AnchorPlacementError, replaceAnchor, StaleAnchorTargetError } from "../core/anchors/placement";
import type { AtomicStat } from "../core/model/stat";
import type { SharedSettings } from "../core/model/settings";
import { type Block, extractBlocks, isDrawingNote, type NoteBlocks } from "../core/scan/blocks";
import type { NoteStructure } from "../core/scan/markdown";
import { type ReconcileAction, type ReconcileResult, reconcile } from "../core/scan/reconcile";
import { detectSubjects, type SubjectIndex } from "../core/subjects";
import { addAnchor, waitForCacheUpdate } from "./anchors/vault-anchors";

/** Notes inside the data folder that are read for anchors only, never extracted (plan §3.3). */
export const ANCHOR_ONLY_NOTES = [SKILLS_NOTE];

export interface ScannerOptions {
  dataFolder: () => string;
  isMainDevice: () => boolean;
  loadSettings: () => Promise<SharedSettings>;
  /** Wait after the last change before re-scanning. Default 1500 ms. */
  debounceMs?: number;
  /** Called after a (re-)scan with the paths that were (re)scanned or removed; `full` after a full scan. */
  onUpdate?: (paths: string[], reason: "full" | "change") => void;
  /** Called when a note or folder is renamed/moved (before the new path is re-scanned), e.g. to move its inbox. */
  onRename?: (oldPath: string, newPath: string) => void;
}

export interface ScanSummary {
  notes: number;
  blocks: number;
  anchored: number;
  flashcardBlocks: number;
  cards: number;
  ms: number;
}

/** metadataCache → the pure scanner's section info (0-based lines). */
export function structureFromCache(cache: CachedMetadata): NoteStructure & { frontmatterTags: string[] } {
  return {
    sections: (cache.sections ?? []).map((s) => ({
      type: s.type,
      startLine: s.position.start.line,
      endLine: s.position.end.line,
      ...(s.id ? { id: s.id } : {}),
    })),
    listItems: (cache.listItems ?? []).map((li) => ({
      startLine: li.position.start.line,
      endLine: li.position.end.line,
      parent: li.parent,
      ...(li.id ? { id: li.id } : {}),
    })),
    headings: (cache.headings ?? []).map((h) => ({ line: h.position.start.line, level: h.level, heading: h.heading })),
    frontmatterTags: parseFrontMatterTags(cache.frontmatter) ?? [],
  };
}

export class VaultScanner {
  /** Scanned notes by vault path. */
  readonly notes = new Map<string, NoteBlocks>();
  private subjects: SubjectIndex | null = null;
  private pending = new Set<string>();
  private timer: number | null = null;
  private subjectsDirty = true;

  constructor(
    private readonly app: App,
    private readonly opts: ScannerOptions,
  ) {}

  /** Hooks metadataCache "changed" and vault rename/delete/create; the plugin unregisters them on unload. */
  register(plugin: Plugin): void {
    const { metadataCache, vault } = this.app;
    plugin.registerEvent(metadataCache.on("changed", (file) => this.queue(file.path)));
    plugin.registerEvent(
      vault.on("rename", (file, oldPath) => {
        this.opts.onRename?.(oldPath, file.path);
        if (file instanceof TFolder) {
          this.subjectsDirty = true;
          for (const p of [...this.notes.keys()]) if (p.startsWith(oldPath + "/")) this.notes.delete(p);
          for (const f of vault.getMarkdownFiles()) if (f.path.startsWith(file.path + "/")) this.queue(f.path);
          return;
        }
        if (this.notes.delete(oldPath)) this.opts.onUpdate?.([oldPath], "change");
        this.queue(file.path);
      }),
    );
    plugin.registerEvent(
      vault.on("delete", (file) => {
        if (file instanceof TFolder) this.subjectsDirty = true;
        const gone = [...this.notes.keys()].filter((p) => p === file.path || p.startsWith(file.path + "/"));
        for (const p of gone) this.notes.delete(p);
        if (gone.length) this.opts.onUpdate?.(gone, "change");
      }),
    );
    plugin.registerEvent(
      vault.on("create", (file: TAbstractFile) => {
        if (file instanceof TFolder) this.subjectsDirty = true;
      }),
    );
    plugin.register(() => this.cancel());
  }

  cancel(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    this.pending.clear();
  }

  /** Marks a note for the next debounced re-scan. */
  queue(path: string): void {
    if (!path.endsWith(".md")) return;
    this.pending.add(path);
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), this.opts.debounceMs ?? 1500);
  }

  private async flush(): Promise<void> {
    this.timer = null;
    const paths = [...this.pending];
    this.pending.clear();
    await this.ensureSubjects();
    const touched: string[] = [];
    for (const p of paths) {
      const file = this.app.vault.getFileByPath(p);
      if (file) {
        if (await this.scanFile(file)) touched.push(p);
        else if (this.notes.delete(p)) touched.push(p);
      } else if (this.notes.delete(p)) touched.push(p);
    }
    if (touched.length) this.opts.onUpdate?.(touched, "change");
  }

  private async ensureSubjects(): Promise<SubjectIndex> {
    if (this.subjects && !this.subjectsDirty) return this.subjects;
    const settings = await this.opts.loadSettings();
    const paths = this.app.vault.getMarkdownFiles().map((f) => f.path);
    const folders = this.app.vault
      .getAllLoadedFiles()
      .filter((f): f is TFolder => f instanceof TFolder)
      .map((f) => f.path);
    this.subjects = detectSubjects(paths, settings, { folders, dataFolder: this.opts.dataFolder() });
    this.subjectsDirty = false;
    return this.subjects;
  }

  /** The subject index of the last scan (null before the first one). */
  subjectIndex(): SubjectIndex | null {
    return this.subjects;
  }

  /** Subject notes (respecting exclusions and hidden subjects) plus the anchor-only notes in the data folder. */
  shouldScan(path: string): boolean {
    if (this.isAnchorOnly(path)) return true;
    if (isDrawingNote(path)) return false;
    return this.subjects?.classify(path).kind === "subject";
  }

  isAnchorOnly(path: string): boolean {
    const folder = this.opts.dataFolder();
    return ANCHOR_ONLY_NOTES.some((n) => path === `${folder}/${n}`);
  }

  /** (Re-)scans one note. Returns null (and keeps nothing) if it is out of scope or not indexed yet. */
  async scanFile(file: TFile): Promise<NoteBlocks | null> {
    await this.ensureSubjects();
    if (file.extension !== "md" || !this.shouldScan(file.path)) {
      this.notes.delete(file.path);
      return null;
    }
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache) return null;
    if (isDrawingNote(file.path, cache.frontmatter)) {
      this.notes.delete(file.path);
      return null;
    }
    const text = await this.app.vault.cachedRead(file);
    const result = extractBlocks({ path: file.path, text, ...structureFromCache(cache) });
    this.notes.set(file.path, result);
    return result;
  }

  /** Scans every note in scope from scratch. */
  async fullScan(): Promise<ScanSummary> {
    const t0 = performance.now();
    this.subjectsDirty = true;
    this.cancel();
    await this.ensureSubjects();
    this.notes.clear();
    for (const file of this.app.vault.getMarkdownFiles()) if (this.shouldScan(file.path)) await this.scanFile(file);
    this.opts.onUpdate?.([...this.notes.keys()], "full");
    const blocks = this.allBlocks();
    return {
      notes: this.notes.size,
      blocks: blocks.length,
      anchored: blocks.filter((b) => b.anchor).length,
      flashcardBlocks: blocks.filter((b) => b.flashcard).length,
      cards: [...this.notes.values()].reduce((n, r) => n + r.cards.length, 0),
      ms: Math.round(performance.now() - t0),
    };
  }

  allBlocks(): Block[] {
    return [...this.notes.values()].flatMap((n) => n.blocks);
  }

  /** Every `su-` anchor currently in the scanned notes. */
  knownAnchors(): Set<string> {
    return new Set(this.allBlocks().flatMap((b) => (b.anchor ? [b.anchor] : [])));
  }

  /** Compares the stats with all scanned blocks; anchor-only notes give no candidates. */
  reconcile(stats: readonly AtomicStat[]): ReconcileResult {
    return reconcile(stats, this.allBlocks(), { extractable: (b) => !this.isAnchorOnly(b.file) });
  }

  private assertMain(): void {
    if (!this.opts.isMainDevice()) throw new Error("[studied-u] only the main device writes anchors");
  }

  /** Writes a new anchor for an unanchored block (main device only). Returns the new ID. */
  async writeAnchor(block: Block, taken: ReadonlySet<string> = new Set()): Promise<string> {
    this.assertMain();
    if (block.anchor) throw new AnchorPlacementError(`block already has ^${block.anchor}`);
    const file = this.app.vault.getFileByPath(block.file);
    if (!file) throw new Error(`[studied-u] note not found: ${block.file}`);
    if (block.foreignId) throw new AnchorPlacementError(`block already has the block ID ^${block.foreignId}`);
    const write = (b: Block) =>
      addAnchor(this.app, file, { kind: b.kind, startLine: b.startLine, endLine: b.endLine, hash: b.hash }, new Set([...taken, ...this.knownAnchors()]));
    let id: string;
    try {
      id = await write(block);
    } catch (e) {
      if (!(e instanceof StaleAnchorTargetError)) throw e;
      // The scan lagged behind the file (debounce, sync): rescan now and retry once where the block is today.
      const fresh = (await this.scanFile(file))?.blocks.filter((b) => b.hash === block.hash && b.kind === block.kind && !b.anchor && !b.foreignId) ?? [];
      if (fresh.length !== 1) throw e;
      id = await write(fresh[0]!);
    }
    await this.scanFile(file);
    return id;
  }

  /** Adds skill lines to Skills.md (created on first use) under the subject's heading (main device only). */
  async appendSkills(lines: readonly { subjectName: string; text: string }[], taken: ReadonlySet<string> = new Set()): Promise<{ file: string; anchor: string; hash: string }[]> {
    this.assertMain();
    const path = `${this.opts.dataFolder()}/${SKILLS_NOTE}`;
    const same = (b: Block, text: string) => normalizeAnswer(b.text) === normalizeAnswer(text);
    const existing = this.app.vault.getFileByPath(path);
    // A job that stopped after writing runs again: a line that is already there is reused.
    const before = existing ? ((await this.scanFile(existing))?.blocks ?? []) : [];
    const used = new Set([...taken, ...this.knownAnchors()]);
    const anchored = lines.map((l) => {
      const anchor = before.find((b) => same(b, l.text))?.anchor ?? generateAnchorId(Math.random, used);
      used.add(anchor);
      return { ...l, anchor };
    });
    const fresh = anchored.filter((l) => !before.some((b) => same(b, l.text)));
    const write = (text: string) => fresh.reduce((t, l) => addSkillLines(t, l.subjectName, [l]), text);
    const file = existing ?? (await this.app.vault.create(path, write("")));
    if (existing && fresh.length) await this.app.vault.process(file, write);
    // metadataCache lags behind the write and list item anchors come from it.
    let blocks: Block[] = [];
    for (let i = 0; i < 50; i++) {
      blocks = (await this.scanFile(file))?.blocks ?? [];
      if (anchored.every((l) => blocks.some((b) => b.anchor === l.anchor))) break;
      await new Promise((r) => window.setTimeout(r, 100));
    }
    return anchored.map((l) => {
      const b = blocks.find((x) => x.anchor === l.anchor);
      if (!b) throw new Error(`[studied-u] skill line not found after writing: ${l.anchor}`);
      return { file: path, anchor: l.anchor, hash: b.hash };
    });
  }

  /** Gives a copied block its own anchor (main device only, plan §3.3 "same ID twice"). Returns the new ID. */
  async reanchorDuplicate(action: Extract<ReconcileAction, { type: "duplicate" }>, taken: ReadonlySet<string> = new Set()): Promise<string> {
    this.assertMain();
    const { block } = action;
    const file = this.app.vault.getFileByPath(block.file);
    if (!file || block.markerLine === undefined) throw new Error(`[studied-u] cannot re-anchor ${block.file}`);
    const id = generateAnchorId(Math.random, new Set([...taken, ...this.knownAnchors()]));
    const indexed = waitForCacheUpdate(this.app, file);
    await this.app.vault.process(file, (text) => replaceAnchor(text, block.markerLine!, action.anchor, id));
    await indexed;
    await this.scanFile(file);
    return id;
  }
}
