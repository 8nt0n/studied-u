// Pure helpers of the Stats screen (tested in model.test.ts).
import { findNode, statsBelow, type OverviewNode, type OverviewStat, type OverviewSubject } from "../../core/stats/overview";

/** The subject tab: `subject` param, else the first subject that has stats, else the first. */
export function selectedSubject(subjects: readonly OverviewSubject[], id: string | undefined): OverviewSubject | null {
  return subjects.find((s) => s.id === id) ?? subjects.find((s) => s.statCount > 0) ?? subjects[0] ?? null;
}

/** The node shown in the panel: `topic` param within the subject, else its first Lernbereich. */
export function selectedNode(subject: OverviewSubject | null, id: string | undefined): OverviewNode | null {
  if (!subject) return null;
  return (id ? findNode(subject.areas, id) : null) ?? subject.areas[0] ?? null;
}

/** Labels from the Lernbereich down to the node ("Software-Engineering › Agile Methoden › Scrum"). */
export function breadcrumb(subject: OverviewSubject, nodeId: string): string[] {
  const walk = (nodes: readonly OverviewNode[], trail: string[]): string[] | null => {
    for (const n of nodes) {
      const t = [...trail, n.label];
      if (n.id === nodeId) return t;
      const hit = walk(n.children, t);
      if (hit) return hit;
    }
    return null;
  };
  return walk(subject.areas, []) ?? [];
}

/** Ids of the nodes on the way to `nodeId` (they start expanded). */
export function ancestors(nodes: readonly OverviewNode[], nodeId: string): string[] {
  for (const n of nodes) {
    if (n.id === nodeId) return [n.id];
    const below = ancestors(n.children, nodeId);
    if (below.length) return [n.id, ...below];
  }
  return [];
}

export interface StatGroup {
  /** null = the node's own stats. */
  label: string | null;
  stats: OverviewStat[];
}

/** The panel list: the node's own stats, then one group per child (its whole subtree). */
export function statGroups(node: OverviewNode): StatGroup[] {
  const groups: StatGroup[] = [];
  if (node.stats.length) groups.push({ label: null, stats: node.stats });
  for (const c of node.children) groups.push({ label: c.label, stats: statsBelow(c) });
  return groups;
}

export function percent(value: number): string {
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)} %`;
}
