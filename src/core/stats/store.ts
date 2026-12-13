// stats.json (plan §2, §3.2): atomic stat definitions + flashcard links. Written only by the main device.
// Stats are never deleted: orphaned/archived ones keep their id so the history in the logs stays attached.

import type { AtomicStat, StatKind, StatsFile, StatTier } from "../model/stat";
import type { ReconcileAction } from "../scan/reconcile";
import { applyReconcile } from "../scan/reconcile";
import type { StorageAdapter } from "../storage/adapter";
import { decodeVersioned, encodeVersioned, type JsonSpec } from "../storage/json";

export const STATS_PATH = "stats.json";

export const STAT_KINDS: readonly StatKind[] = ["begriff", "zusammenhang", "ablauf", "formel", "methode", "fakt", "skill"];
export const STAT_TIERS: readonly StatTier[] = ["core", "detail"];
const STATUSES = new Set(["active", "check", "orphaned", "archived"]);

function normalizeStat(raw: unknown): AtomicStat | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.anchor !== "string" || typeof r.text !== "string") return null;
  const s: AtomicStat = {
    id: r.id,
    anchor: r.anchor,
    file: typeof r.file === "string" ? r.file : "",
    text: r.text,
    kind: STAT_KINDS.includes(r.kind as StatKind) ? (r.kind as StatKind) : "fakt",
    tier: r.tier === "detail" ? "detail" : "core",
    sourceHash: typeof r.sourceHash === "string" ? r.sourceHash : "",
    status: STATUSES.has(r.status as string) ? (r.status as AtomicStat["status"]) : "active",
    created: typeof r.created === "string" ? r.created : "",
  };
  if (typeof r.subject === "string") s.subject = r.subject;
  if (typeof r.area === "string") s.area = r.area;
  if (r.orphanReason === "gone" || r.orphanReason === "verify") s.orphanReason = r.orphanReason;
  return s;
}

export const STATS_SPEC: JsonSpec<StatsFile> = {
  version: 1,
  defaults: () => ({ stats: [], cardLinks: {} }),
  normalize: (data) => {
    const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const stats = Array.isArray(d.stats) ? d.stats.map(normalizeStat).filter((s): s is AtomicStat => s !== null) : [];
    const cardLinks: Record<string, string[]> = {};
    if (d.cardLinks && typeof d.cardLinks === "object")
      for (const [k, v] of Object.entries(d.cardLinks as Record<string, unknown>))
        if (Array.isArray(v)) cardLinks[k] = v.filter((x): x is string => typeof x === "string");
    return { stats, cardLinks };
  },
};

export class NotMainDeviceError extends Error {
  constructor(what: string) {
    super(`[studied-u] only the main device writes ${what}`);
  }
}

/**
 * stats.json on disk has a stat with the same id as one this device created, but a different record (another main
 * device used the id while this one had an outdated copy). Nothing is written; ids are never reused (plan §3.2).
 */
export class StatsConflictError extends Error {
  constructor(readonly ids: string[]) {
    super(`[studied-u] stats.json changed on disk and already has stat id(s) ${ids.join(", ")} with other content; not saved`);
  }
}

/** Reads a data file's raw text, null if it is missing. */
export async function readDiskText(storage: StorageAdapter, path: string): Promise<string | null> {
  return (await storage.exists(path)) ? storage.readText(path) : null;
}

/** Patch for one stat (verify job, Review inbox edits). */
export type StatPatch = Partial<Pick<AtomicStat, "text" | "kind" | "tier" | "sourceHash" | "status" | "file" | "subject" | "area" | "orphanReason">>;

/**
 * In-memory copy of stats.json with explicit save. Reads work on every device; `save` throws unless `isMain()`.
 * Writes are serialized.
 *
 * The file can change under us (a sync lands, the main role moved from another device), so the store remembers the
 * text it last read or wrote. `refresh()` re-reads it when the text on disk differs, and `save()` checks again right
 * before writing: local changes since the last load/save (tracked per stat id / card key) are merged on top of the
 * disk version instead of overwriting it. A stat this device created whose id exists on disk with other content
 * throws StatsConflictError.
 */
export class StatsStore {
  private file: StatsFile = STATS_SPEC.defaults();
  private loaded = false;
  private writing: Promise<unknown> = Promise.resolve();
  /** Raw text of stats.json as last read/written (null = missing). */
  private diskText: string | null = null;
  /** Stat ids created / changed since the last load or save. */
  private added = new Set<string>();
  private changed = new Set<string>();
  private linked = new Set<string>();

  constructor(
    private readonly storage: StorageAdapter,
    private readonly isMain: () => boolean,
  ) {}

  private decode(text: string | null): StatsFile {
    return text === null ? STATS_SPEC.defaults() : decodeVersioned(text, STATS_SPEC, STATS_PATH).data;
  }

  /** Reads stats.json, dropping unsaved local changes. */
  async load(): Promise<StatsFile> {
    const text = await readDiskText(this.storage, STATS_PATH);
    this.file = this.decode(text);
    this.diskText = text;
    this.loaded = true;
    this.added.clear();
    this.changed.clear();
    this.linked.clear();
    return this.file;
  }

  /**
   * Re-reads stats.json if it changed on disk since the last load/save; unsaved local changes are kept on top.
   * Returns true if the in-memory copy was replaced. Throws StatsConflictError (see the class comment).
   */
  async refresh(): Promise<boolean> {
    if (!this.loaded) {
      await this.load();
      return true;
    }
    const text = await readDiskText(this.storage, STATS_PATH);
    if (text === this.diskText) return false;
    this.file = this.mergeOnto(this.decode(text));
    this.diskText = text;
    return true;
  }

  /** `disk` with this device's unsaved changes applied. */
  private mergeOnto(disk: StatsFile): StatsFile {
    if (!this.isDirty) return disk;
    const local = new Map(this.file.stats.map((s) => [s.id, s]));
    const index = new Map(disk.stats.map((s, i) => [s.id, i]));
    const clash = [...this.added].filter((id) => index.has(id) && JSON.stringify(disk.stats[index.get(id)!]) !== JSON.stringify(local.get(id)));
    if (clash.length) throw new StatsConflictError(clash);
    for (const id of new Set([...this.added, ...this.changed])) {
      const s = local.get(id);
      if (!s) continue;
      const i = index.get(id);
      if (i === undefined) disk.stats.push(s);
      else disk.stats[i] = s;
    }
    for (const key of this.linked) disk.cardLinks[key] = [...new Set([...(disk.cardLinks[key] ?? []), ...(this.file.cardLinks[key] ?? [])])];
    return disk;
  }

  private async ensure(): Promise<void> {
    if (!this.loaded) await this.load();
  }

  get stats(): readonly AtomicStat[] {
    return this.file.stats;
  }
  get cardLinks(): Readonly<Record<string, string[]>> {
    return this.file.cardLinks;
  }
  get isDirty(): boolean {
    return this.added.size + this.changed.size + this.linked.size > 0;
  }

  async all(): Promise<readonly AtomicStat[]> {
    await this.ensure();
    return this.file.stats;
  }

  get(id: string): AtomicStat | undefined {
    return this.file.stats.find((s) => s.id === id);
  }

  byAnchor(anchor: string): AtomicStat[] {
    return this.file.stats.filter((s) => s.anchor === anchor);
  }

  byFile(file: string): AtomicStat[] {
    return this.file.stats.filter((s) => s.file === file);
  }

  /** Applies reconcile actions (status/file changes). Returns the ids whose record changed. */
  async applyReconcile(actions: readonly ReconcileAction[]): Promise<string[]> {
    await this.ensure();
    const before = new Map(this.file.stats.map((s) => [s.id, JSON.stringify(s)]));
    this.file.stats = applyReconcile(this.file.stats, actions);
    const changed = this.file.stats.filter((s) => before.get(s.id) !== JSON.stringify(s)).map((s) => s.id);
    for (const id of changed) this.changed.add(id);
    return changed;
  }

  async add(stats: readonly AtomicStat[]): Promise<void> {
    await this.ensure();
    const ids = new Set(this.file.stats.map((s) => s.id));
    for (const s of stats) {
      if (ids.has(s.id)) throw new Error(`[studied-u] stat id ${s.id} is taken`);
      ids.add(s.id);
      this.file.stats.push({ ...s });
      this.added.add(s.id);
    }
  }

  async update(id: string, patch: StatPatch): Promise<AtomicStat> {
    await this.ensure();
    const s = this.file.stats.find((x) => x.id === id);
    if (!s) throw new Error(`[studied-u] unknown stat ${id}`);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete (s as unknown as Record<string, unknown>)[k];
      else (s as unknown as Record<string, unknown>)[k] = v;
    }
    if (!this.added.has(id)) this.changed.add(id);
    return s;
  }

  /** Adds stat ids to a card's links (deduplicated). */
  async linkCard(cardKey: string, statIds: readonly string[]): Promise<void> {
    await this.ensure();
    if (!statIds.length) return;
    const cur = this.file.cardLinks[cardKey] ?? [];
    const next = [...new Set([...cur, ...statIds])];
    if (next.length !== cur.length) {
      this.file.cardLinks[cardKey] = next;
      this.linked.add(cardKey);
    }
  }

  /** Every id ever used (ids are never reused, plan §3.2). Call `refresh()` first so ids from disk count too. */
  takenIds(): Set<string> {
    return new Set(this.file.stats.map((s) => s.id));
  }

  /**
   * Writes stats.json if something changed (main device only). If the file changed on disk since it was read, the
   * local changes are merged onto the disk version first (never a blind overwrite).
   */
  async save(force = false): Promise<boolean> {
    if (!this.isDirty && !force) return false;
    if (!this.isMain()) throw new NotMainDeviceError("stats.json");
    const run = this.writing.then(async () => {
      if (!this.isDirty && !force) return;
      await this.ensure();
      const text = await readDiskText(this.storage, STATS_PATH);
      if (text !== this.diskText) this.file = this.mergeOnto(this.decode(text));
      const out = encodeVersioned<StatsFile>({ stats: this.file.stats, cardLinks: this.file.cardLinks }, STATS_SPEC);
      const pending = { added: [...this.added], changed: [...this.changed], linked: [...this.linked] };
      await this.storage.writeText(STATS_PATH, out);
      this.diskText = out;
      // Only what was written; a change made while writing stays pending.
      for (const id of pending.added) this.added.delete(id);
      for (const id of pending.changed) this.changed.delete(id);
      for (const k of pending.linked) this.linked.delete(k);
    });
    this.writing = run.catch(() => undefined);
    await run;
    return true;
  }
}
