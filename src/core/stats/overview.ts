/**
 * The Stats page tree (plan §8.3): subject → Lernbereich → topic path → stats, each level with mastery, number of
 * stats and due count. Pure: stats + topic assignments + subjects + a MasterySource in, plain objects out.
 */

import type { AtomicStat } from "../model/stat";
import { groupMastery, type MasterySource } from "./mastery";
import { NO_AREA, topicId, type TopicAssignment } from "./topics";

export interface OverviewStat {
  id: string;
  text: string;
  kind: AtomicStat["kind"];
  tier: AtomicStat["tier"];
  file: string;
  anchor: string;
  /** "check" = the source changed and the AI check is pending. */
  status: AtomicStat["status"];
  mastery: number;
  due: boolean;
  /** Never practiced. */
  isNew: boolean;
}

export interface OverviewCounts {
  mastery: number;
  statCount: number;
  due: number;
}

export interface OverviewNode extends OverviewCounts {
  /** topicId for topics, `<subject>/<area|_>` for Lernbereiche. */
  id: string;
  label: string;
  level: "area" | "topic";
  /** Stats directly on this node (topic leaves; "Ohne Thema" collects ungrouped stats of an area). */
  stats: OverviewStat[];
  children: OverviewNode[];
}

export interface OverviewSubject extends OverviewCounts {
  id: string;
  name: string;
  emoji?: string;
  areas: OverviewNode[];
}

export interface OverviewSubjectInput {
  id: string;
  name: string;
  emoji?: string;
  hidden?: boolean;
  areas: readonly { id: string; name: string }[];
}

export const UNGROUPED_LABEL = "Ohne Thema";
export const NO_AREA_LABEL = "Ohne Lernbereich";

/** Only these statuses are part of learning (orphaned/archived are kept, but not shown here). */
const VISIBLE: ReadonlySet<AtomicStat["status"]> = new Set(["active", "check"]);

export function buildOverview(o: {
  subjects: readonly OverviewSubjectInput[];
  stats: readonly AtomicStat[];
  assignments: Readonly<Record<string, TopicAssignment>>;
  mastery: MasterySource;
}): OverviewSubject[] {
  const all: OverviewStat[] = [];
  const meta = new Map<string, { subject?: string; area?: string }>();
  for (const s of o.stats) {
    if (!VISIBLE.has(s.status)) continue;
    const m = o.mastery.get(s.id);
    all.push({ id: s.id, text: s.text, kind: s.kind, tier: s.tier, file: s.file, anchor: s.anchor, status: s.status, mastery: m?.mastery ?? 0, due: m?.due ?? false, isNew: !m });
    meta.set(s.id, { subject: s.subject, area: s.area });
  }

  const out: OverviewSubject[] = [];
  for (const subj of o.subjects) {
    if (subj.hidden) continue;
    const mine = all.filter((s) => (o.assignments[s.id]?.subject ?? meta.get(s.id)?.subject) === subj.id);
    const areaOf = (s: OverviewStat): string | null => {
      const a = o.assignments[s.id];
      return a && a.subject === subj.id ? a.area : (meta.get(s.id)?.area ?? null);
    };
    const areaIds = [...subj.areas.map((a) => a.id)];
    for (const s of mine) {
      const a = areaOf(s);
      if (a !== null && !areaIds.includes(a)) areaIds.push(a);
    }
    const areas: OverviewNode[] = [];
    const build = (areaId: string | null, label: string) => {
      const stats = mine.filter((s) => areaOf(s) === areaId);
      if (!stats.length) return;
      areas.push(areaNode(subj.id, areaId, label, stats, o.assignments));
    };
    for (const id of areaIds) build(id, subj.areas.find((a) => a.id === id)?.name ?? id);
    build(null, NO_AREA_LABEL);
    out.push({ id: subj.id, name: subj.name, ...(subj.emoji ? { emoji: subj.emoji } : {}), areas, ...counts(mine) });
  }
  return out;
}

function counts(stats: readonly OverviewStat[]): OverviewCounts {
  return { mastery: groupMastery(stats), statCount: stats.length, due: stats.filter((s) => s.due).length };
}

function areaNode(subject: string, area: string | null, label: string, stats: OverviewStat[], assignments: Readonly<Record<string, TopicAssignment>>): OverviewNode {
  const root: OverviewNode = { id: `${subject}/${area ?? NO_AREA}`, label, level: "area", stats: [], children: [], mastery: 0, statCount: 0, due: 0 };
  const ungrouped: OverviewStat[] = [];
  for (const s of stats) {
    const a = assignments[s.id];
    const path = a && a.subject === subject && a.area === area ? a.path : [];
    if (!path.length) {
      ungrouped.push(s);
      continue;
    }
    let node = root;
    path.forEach((name, i) => {
      let child = node.children.find((c) => c.label === name);
      if (!child) {
        child = { id: topicId({ subject, area, path: path.slice(0, i + 1) }), label: name, level: "topic", stats: [], children: [], mastery: 0, statCount: 0, due: 0 };
        node.children.push(child);
      }
      node = child;
    });
    node.stats.push(s);
  }
  sortTree(root.children);
  if (ungrouped.length)
    root.children.push({ id: topicId({ subject, area, path: [UNGROUPED_LABEL] }), label: UNGROUPED_LABEL, level: "topic", stats: ungrouped, children: [], mastery: 0, statCount: 0, due: 0 });
  fill(root);
  return root;
}

function sortTree(nodes: OverviewNode[]): void {
  nodes.sort((a, b) => a.label.localeCompare(b.label, "de", { numeric: true }));
  for (const n of nodes) sortTree(n.children);
}

/** Fills counts bottom-up; returns all stats below the node. */
function fill(node: OverviewNode): OverviewStat[] {
  node.stats.sort((a, b) => (a.tier === b.tier ? a.text.localeCompare(b.text, "de") : a.tier === "core" ? -1 : 1));
  const below = [...node.stats, ...node.children.flatMap(fill)];
  Object.assign(node, counts(below));
  return below;
}

/** All stats below a node (its own first, then the children's). */
export function statsBelow(node: OverviewNode): OverviewStat[] {
  return [...node.stats, ...node.children.flatMap(statsBelow)];
}

/** Finds a node by id anywhere in a subject's tree. */
export function findNode(nodes: readonly OverviewNode[], id: string): OverviewNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = findNode(n.children, id);
    if (hit) return hit;
  }
  return null;
}
