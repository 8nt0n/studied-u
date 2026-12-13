// topics.json (plan §3.4): the AI topic path of every stat, built per Lernbereich. Derived data (can be rebuilt with
// "Regroup"); the user's moves are `topic_override` log events replayed on top, so they survive a regroup.
// Written only by the main device.

import type { TopicOverrideEvent } from "../model/log";
import type { StorageAdapter } from "../storage/adapter";
import { decodeVersioned, encodeVersioned, type JsonSpec } from "../storage/json";
import { NotMainDeviceError, readDiskText } from "./store";

export const TOPICS_PATH = "topics.json";
/** Separator inside a topic path when shown or stored as one string. */
export const TOPIC_SEP = " › ";
/** Lernbereich key for notes directly in the subject folder. */
export const NO_AREA = "_";

export interface TopicAssignment {
  subject: string;
  /** Lernbereich id, or null for notes directly in the subject folder. */
  area: string | null;
  /** 1–3 levels, e.g. ["Vorgehensmodelle", "Spiralmodell"]. */
  path: string[];
}

export interface TopicsFile {
  /** Stat id → AI topic. */
  assignments: Record<string, TopicAssignment>;
  /** areaKey(subject, area) → ISO time of the last grouping pass. */
  groupedAt: Record<string, string>;
}

export const TOPICS_SPEC: JsonSpec<TopicsFile> = {
  version: 1,
  defaults: () => ({ assignments: {}, groupedAt: {} }),
  normalize: (data) => {
    const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const assignments: Record<string, TopicAssignment> = {};
    if (d.assignments && typeof d.assignments === "object")
      for (const [id, raw] of Object.entries(d.assignments as Record<string, unknown>)) {
        const a = raw as Partial<TopicAssignment> | null;
        if (!a || typeof a.subject !== "string" || !Array.isArray(a.path)) continue;
        const path = a.path.filter((p): p is string => typeof p === "string" && p.trim() !== "");
        if (path.length) assignments[id] = { subject: a.subject, area: typeof a.area === "string" ? a.area : null, path };
      }
    const groupedAt: Record<string, string> = {};
    if (d.groupedAt && typeof d.groupedAt === "object")
      for (const [k, v] of Object.entries(d.groupedAt as Record<string, unknown>)) if (typeof v === "string") groupedAt[k] = v;
    return { assignments, groupedAt };
  },
};

export function areaKey(subject: string, area: string | null | undefined): string {
  return `${subject}/${area ?? NO_AREA}`;
}

/**
 * Topic id = "<subject>/<area or _>/<path joined with ' › '>". Self-describing, so a `topic_override` can point at a
 * topic the AI never made (the user created it in the Stats view).
 */
export function topicId(t: TopicAssignment): string {
  return `${areaKey(t.subject, t.area)}/${t.path.join(TOPIC_SEP)}`;
}

export function parseTopicId(id: string): TopicAssignment | null {
  const a = id.indexOf("/");
  const b = a < 0 ? -1 : id.indexOf("/", a + 1);
  if (a <= 0 || b < 0) return null;
  const path = id
    .slice(b + 1)
    .split(TOPIC_SEP)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!path.length) return null;
  const area = id.slice(a + 1, b);
  return { subject: id.slice(0, a), area: area === NO_AREA ? null : area, path };
}

/** Cleans an AI topic path: trimmed, no empty levels, no separators inside a level, at most `maxDepth` levels. */
export function cleanTopicPath(path: readonly string[], maxDepth = 3): string[] {
  return path
    .map((p) => p.replace(/\s*[›>/]\s*/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, maxDepth);
}

/**
 * AI topics + the user's overrides (log events, in time order; the latest per stat wins, `topic: null` = back to the
 * AI grouping). Unparseable override ids are ignored.
 */
export function effectiveTopics(file: TopicsFile, overrides: readonly Pick<TopicOverrideEvent, "stat" | "topic">[]): Record<string, TopicAssignment> {
  const out: Record<string, TopicAssignment> = {};
  for (const [id, t] of Object.entries(file.assignments)) out[id] = { ...t, path: [...t.path] };
  const last = new Map<string, string | null>();
  for (const o of overrides) last.set(o.stat, o.topic);
  for (const [stat, topic] of last) {
    if (topic === null) continue;
    const t = parseTopicId(topic);
    if (t) out[stat] = t;
  }
  return out;
}

export interface TopicNode {
  name: string;
  /** topicId of this node. */
  id: string;
  statIds: string[];
  children: TopicNode[];
}

/** Builds the tree of one Lernbereich from (effective) assignments. Children sorted by name. */
export function topicTree(assignments: Record<string, TopicAssignment>, subject: string, area: string | null): TopicNode[] {
  const roots: TopicNode[] = [];
  for (const [statId, t] of Object.entries(assignments)) {
    if (t.subject !== subject || t.area !== area) continue;
    let level = roots;
    let node: TopicNode | undefined;
    t.path.forEach((name, i) => {
      node = level.find((n) => n.name === name);
      if (!node) {
        node = { name, id: topicId({ subject, area, path: t.path.slice(0, i + 1) }), statIds: [], children: [] };
        level.push(node);
      }
      level = node.children;
    });
    node?.statIds.push(statId);
  }
  const sort = (nodes: TopicNode[]) => {
    nodes.sort((a, b) => a.name.localeCompare(b.name, "de"));
    for (const n of nodes) sort(n.children);
  };
  sort(roots);
  return roots;
}

/** Distinct topic paths already used in a Lernbereich (given to the grouping job so names stay stable). */
export function existingPaths(file: TopicsFile, subject: string, area: string | null): string[][] {
  const seen = new Map<string, string[]>();
  for (const t of Object.values(file.assignments))
    if (t.subject === subject && t.area === area) seen.set(t.path.join(TOPIC_SEP), t.path);
  return [...seen.values()].sort((a, b) => a.join(TOPIC_SEP).localeCompare(b.join(TOPIC_SEP), "de"));
}

/**
 * In-memory copy of topics.json. Like StatsStore it remembers the text it last read/wrote: `refresh()` reloads when
 * the file changed on disk (sync, main role moved), and a grouping pass is applied to the current disk version.
 */
export class TopicsStore {
  private file: TopicsFile = TOPICS_SPEC.defaults();
  private loaded = false;
  private diskText: string | null = null;

  constructor(
    private readonly storage: StorageAdapter,
    private readonly isMain: () => boolean,
  ) {}

  private decode(text: string | null): TopicsFile {
    return text === null ? TOPICS_SPEC.defaults() : decodeVersioned(text, TOPICS_SPEC, TOPICS_PATH).data;
  }

  async load(): Promise<TopicsFile> {
    const text = await readDiskText(this.storage, TOPICS_PATH);
    this.file = this.decode(text);
    this.diskText = text;
    this.loaded = true;
    return this.file;
  }

  /** Reloads topics.json if it changed on disk since the last load/save. Returns true if it reloaded. */
  async refresh(): Promise<boolean> {
    if (this.loaded && (await readDiskText(this.storage, TOPICS_PATH)) === this.diskText) return false;
    await this.load();
    return true;
  }

  async get(): Promise<TopicsFile> {
    if (!this.loaded) await this.load();
    return this.file;
  }

  /**
   * Stores a grouping pass. `replace` = a full regroup of the area: assignments of that area not in `result` are
   * dropped (their stats get grouped again next time). Otherwise the result is merged in. Applied to the file as it
   * is on disk right now.
   */
  async setGroup(subject: string, area: string | null, result: Record<string, string[]>, at: string, replace: boolean): Promise<void> {
    if (!this.isMain()) throw new NotMainDeviceError("topics.json");
    await this.refresh();
    const file = this.file;
    if (replace)
      for (const [id, t] of Object.entries(file.assignments)) if (t.subject === subject && t.area === area) delete file.assignments[id];
    for (const [id, path] of Object.entries(result)) {
      const clean = cleanTopicPath(path);
      if (clean.length) file.assignments[id] = { subject, area, path: clean };
    }
    file.groupedAt[areaKey(subject, area)] = at;
    await this.save();
  }

  async save(): Promise<void> {
    if (!this.isMain()) throw new NotMainDeviceError("topics.json");
    const out = encodeVersioned(this.file, TOPICS_SPEC);
    await this.storage.writeText(TOPICS_PATH, out);
    this.diskText = out;
  }
}
