// Exam scope (plan §6.2): stored as stat ids in the event note. Pure helpers for the Standing tree (scope stats
// grouped by topic with mastery), the tick/untick editor (the subject's whole tree) and the resolve_scope AI job
// (description + topic tree → stat ids, router job "resolve_scope").

import type { AIRouter, RoutedResult } from "../ai/router";
import { RESOLVE_SCOPE_SCHEMA, RESOLVE_SCOPE_SYSTEM, type ResolveScopeResponse } from "../prompts/resolve-scope";
import { AiJobError } from "../stats/jobs";
import type { OverviewNode, OverviewStat, OverviewSubject } from "../stats/overview";
import { answerLang, systemIn } from "../i18n/ai";

/** One row of the Standing tree / the scope editor. Leaves are stats (statId set). */
export interface ScopeNode {
  id: string;
  label: string;
  /** 0..1 (group mastery as on the Stats page). */
  mastery: number;
  /** All stat ids below (a leaf: just its own). */
  statIds: string[];
  statId?: string;
  children: ScopeNode[];
}

function statNode(s: OverviewStat): ScopeNode {
  return { id: `stat:${s.id}`, label: s.text, mastery: s.mastery, statIds: [s.id], statId: s.id, children: [] };
}

function fromOverview(n: OverviewNode): ScopeNode {
  const children = [...n.children.map(fromOverview), ...n.stats.map(statNode)];
  return { id: n.id, label: n.label, mastery: n.mastery, statIds: children.flatMap((c) => c.statIds), children };
}

/**
 * Tree of overview subjects: one subject → its Lernbereiche; one Lernbereich → its topics directly (the mockup's
 * Standing starts at the topics). Several subjects → one node per subject.
 */
export function scopeTree(subjects: readonly OverviewSubject[]): ScopeNode[] {
  const subjectNodes = subjects
    .filter((s) => s.statCount > 0)
    .map((s): ScopeNode => {
      const areas = s.areas.map(fromOverview);
      const children = areas.length === 1 ? areas[0].children : areas;
      return { id: s.id, label: s.name, mastery: s.mastery, statIds: areas.flatMap((a) => a.statIds), children };
    });
  return subjectNodes.length === 1 ? subjectNodes[0].children : subjectNodes;
}

/** Scope ids that are still stats (deleted stats are ignored for Standing/readiness; the note keeps them). */
export function liveScope(scope: readonly string[], known: ReadonlySet<string>): string[] {
  return scope.filter((id) => known.has(id));
}

/** Subjects the scope editor / resolve_scope offer: the exam's subject, or all when it matches none (hand-typed). */
export function subjectsForScope<T extends { id: string }>(all: readonly T[], subject: string | undefined): T[] {
  const own = subject ? all.filter((s) => s.id === subject) : [];
  return own.length ? own : [...all];
}

/** "all" | "some" | "none" of a node's stats are in the scope. */
export function scopeState(node: Pick<ScopeNode, "statIds">, scope: ReadonlySet<string>): "all" | "some" | "none" {
  const n = node.statIds.filter((id) => scope.has(id)).length;
  return n === 0 ? "none" : n === node.statIds.length ? "all" : "some";
}

/** Adds or removes stat ids; result sorted and unique. */
export function toggleScope(scope: readonly string[], ids: readonly string[], on: boolean): string[] {
  const set = new Set(scope);
  for (const id of ids) {
    if (on) set.add(id);
    else set.delete(id);
  }
  return [...set].sort();
}

// ---- resolve_scope job --------------------------------------------------------------------------------------------

export interface ResolveScopeInput {
  title: string;
  date: string;
  subjectName: string;
  subjectId?: string;
  description: string;
  /** The subject's tree (scopeTree of its overview), stats as leaves. */
  tree: readonly ScopeNode[];
}

/** Tree as prompt lines: headings for topics, "- s1: text" for stats (returned map: temp id → stat id). */
export function scopeTreeLines(tree: readonly ScopeNode[]): { lines: string[]; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  const lines: string[] = [];
  const walk = (nodes: readonly ScopeNode[], path: string[]) => {
    for (const n of nodes) {
      if (n.statId) {
        const temp = `s${ids.size + 1}`;
        ids.set(temp, n.statId);
        lines.push(`- ${temp}: ${n.label.replace(/\s+/g, " ").trim()}`);
      } else {
        lines.push(`${"#".repeat(Math.min(path.length + 2, 6))} ${[...path, n.label].join(" › ")}`);
        walk(n.children, [...path, n.label]);
      }
    }
  };
  walk(tree, []);
  return { lines, ids };
}

/** User prompt with temp ids s1, s2 … (returned map: temp id → stat id). */
export function buildResolveScopePrompt(input: ResolveScopeInput): { prompt: string; ids: Map<string, string> } {
  const { lines, ids } = scopeTreeLines(input.tree);
  const prompt = [
    `Exam: ${input.title}`,
    `Date: ${input.date}`,
    `Subject: ${input.subjectName}`,
    "",
    "Description of the scope (the student's words):",
    input.description.trim() || "(none)",
    "",
    "Topic tree with learning goals:",
    ...lines,
  ].join("\n");
  return { prompt, ids };
}

/** Runs the job; returns the chosen stat ids (unknown temp ids dropped). Throws AiJobError on failure. */
export async function runResolveScope(
  router: Pick<AIRouter, "generateJSON">,
  input: ResolveScopeInput,
): Promise<{ statIds: string[]; unknown: string[]; result: RoutedResult<ResolveScopeResponse> }> {
  const { prompt, ids } = buildResolveScopePrompt(input);
  const r = await router.generateJSON<ResolveScopeResponse>(
    "resolve_scope",
    { system: systemIn(RESOLVE_SCOPE_SYSTEM, answerLang(input.subjectId)), prompt, schema: RESOLVE_SCOPE_SCHEMA },
    input.subjectId ? { subject: input.subjectId } : {},
  );
  if (!r.ok) throw new AiJobError("resolve_scope", r);
  const statIds: string[] = [];
  const unknown: string[] = [];
  for (const t of r.value.statIds) {
    const id = ids.get(t.trim());
    if (id) statIds.push(id);
    else unknown.push(t);
  }
  return { statIds: [...new Set(statIds)].sort(), unknown, result: r };
}
