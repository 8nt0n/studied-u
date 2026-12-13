// Previous stats + current blocks → what changed (plan §3.3, step 2). Pure.
// The caller passes the blocks of ALL scanned notes (the scanner keeps them per file), so a moved anchor is found
// wherever it went.

import type { AtomicStat } from "../model/stat";
import type { Block } from "./blocks";

export type ReconcileAction =
  /** Anchor in the same note, same text. */
  | { type: "unchanged"; statId: string; anchor: string; block: Block }
  /** Same note, text edited: the stat goes to `check` (the AI asks "does this block still teach this stat?"). */
  | { type: "changed"; statId: string; anchor: string; block: Block; oldHash: string }
  /** Anchor now lives in another note (text was moved). `changed` = the text was edited too. */
  | { type: "moved"; statId: string; anchor: string; from: string; block: Block; changed: boolean }
  /** An orphaned stat's anchor is back. */
  | { type: "restored"; statId: string; anchor: string; block: Block; changed: boolean }
  /** Anchor gone everywhere: history kept, hidden from sessions, shown in the Review inbox. */
  | { type: "orphaned"; statId: string; anchor: string; lastFile: string }
  /** Same anchor in a second block (copied paragraph): the copy needs a new anchor and is new content. */
  | { type: "duplicate"; anchor: string; block: Block; original: Block }
  /** A `su-` anchor no stat knows (e.g. stats.json not synced yet). Left alone. */
  | { type: "untracked"; anchor: string; block: Block }
  /** Block without anchor: the AI may propose stats for it. */
  | { type: "candidate"; block: Block };

export type ReconcileActionType = ReconcileAction["type"];

export interface ReconcileOptions {
  /** Whether a block's text may be extracted (false for anchor-only notes like Studied.u/Skills.md). Default: all. */
  extractable?: (block: Block) => boolean;
  /** Shorter normalized texts are no candidates. Default 8. */
  minCandidateChars?: number;
}

export interface ReconcileResult {
  actions: ReconcileAction[];
  counts: Record<ReconcileActionType, number>;
  /** Blocks for the AI: candidates plus duplicate copies (after they got their new anchor). */
  candidates: Block[];
}

const byPosition = (a: Block, b: Block) => (a.file === b.file ? a.startLine - b.startLine : a.file < b.file ? -1 : 1);

export function reconcile(stats: readonly AtomicStat[], blocks: readonly Block[], opts: ReconcileOptions = {}): ReconcileResult {
  const extractable = opts.extractable ?? (() => true);
  const minChars = opts.minCandidateChars ?? 8;
  const actions: ReconcileAction[] = [];
  const candidates: Block[] = [];

  const blocksByAnchor = new Map<string, Block[]>();
  for (const b of [...blocks].sort(byPosition)) {
    if (!b.anchor) continue;
    const list = blocksByAnchor.get(b.anchor) ?? [];
    list.push(b);
    blocksByAnchor.set(b.anchor, list);
  }
  const statsByAnchor = new Map<string, AtomicStat[]>();
  for (const s of stats) {
    const list = statsByAnchor.get(s.anchor) ?? [];
    list.push(s);
    statsByAnchor.set(s.anchor, list);
  }

  for (const [anchor, own] of statsByAnchor) {
    const found = blocksByAnchor.get(anchor) ?? [];
    if (found.length === 0) {
      for (const s of own) {
        if (s.status === "active" || s.status === "check") actions.push({ type: "orphaned", statId: s.id, anchor, lastFile: s.file });
      }
      continue;
    }
    // The original: in a stat's known note with the known text, then in its note, then anywhere with the known text.
    const files = new Set(own.map((s) => s.file));
    const hashes = new Set(own.map((s) => s.sourceHash));
    const primary =
      found.find((b) => files.has(b.file) && hashes.has(b.hash)) ??
      found.find((b) => files.has(b.file)) ??
      found.find((b) => hashes.has(b.hash)) ??
      found[0]!;
    for (const s of own) {
      const changed = s.sourceHash !== primary.hash;
      // Orphaned by the AI check: the anchor is still there; only a new edit of the text brings the stat back. Moving
      // the unchanged paragraph to another note only updates the file (applyReconcile keeps it orphaned).
      if (s.status === "orphaned" && s.orphanReason === "verify" && !changed)
        actions.push(s.file === primary.file ? { type: "unchanged", statId: s.id, anchor, block: primary } : { type: "moved", statId: s.id, anchor, from: s.file, block: primary, changed: false });
      else if (s.status === "orphaned") actions.push({ type: "restored", statId: s.id, anchor, block: primary, changed });
      else if (s.file !== primary.file) actions.push({ type: "moved", statId: s.id, anchor, from: s.file, block: primary, changed });
      else if (changed) actions.push({ type: "changed", statId: s.id, anchor, block: primary, oldHash: s.sourceHash });
      else actions.push({ type: "unchanged", statId: s.id, anchor, block: primary });
    }
    for (const b of found) if (b !== primary) actions.push({ type: "duplicate", anchor, block: b, original: primary });
  }

  for (const [anchor, found] of blocksByAnchor) {
    if (statsByAnchor.has(anchor)) continue;
    const [first, ...copies] = found;
    actions.push({ type: "untracked", anchor, block: first! });
    for (const b of copies) actions.push({ type: "duplicate", anchor, block: b, original: first! });
  }

  for (const b of [...blocks].sort(byPosition)) {
    // A block with a foreign block ID (^my-id, Excalidraw) is never anchored, so it is no candidate either.
    if (b.anchor || b.foreignId || b.flashcard || !extractable(b) || b.text.length < minChars) continue;
    actions.push({ type: "candidate", block: b });
    candidates.push(b);
  }
  for (const a of actions) if (a.type === "duplicate" && !a.block.flashcard && extractable(a.block)) candidates.push(a.block);

  const counts: Record<ReconcileActionType, number> = {
    unchanged: 0,
    changed: 0,
    moved: 0,
    restored: 0,
    orphaned: 0,
    duplicate: 0,
    untracked: 0,
    candidate: 0,
  };
  for (const a of actions) counts[a.type]++;
  return { actions, counts, candidates };
}

/**
 * Applies the stat-level actions: `changed` → status `check`, `moved` → new file (and `check` if edited),
 * `orphaned` → `orphaned`, `restored` → `active` (or `check` if edited). Archived stats only get their file updated.
 * `sourceHash` is left as is; it is updated when the AI check (keep/reword/orphan) is done. Returns new objects.
 */
export function applyReconcile(stats: readonly AtomicStat[], actions: readonly ReconcileAction[]): AtomicStat[] {
  const byId = new Map<string, AtomicStat>(stats.map((s) => [s.id, { ...s }]));
  for (const a of actions) {
    if (!("statId" in a)) continue;
    const s = byId.get(a.statId);
    if (!s) continue;
    const archived = s.status === "archived";
    switch (a.type) {
      case "unchanged":
        break;
      case "changed":
        if (!archived) s.status = "check";
        break;
      case "moved":
        s.file = a.block.file;
        if (!archived && a.changed) s.status = "check";
        break;
      case "restored":
        s.file = a.block.file;
        s.status = a.changed ? "check" : "active";
        delete s.orphanReason;
        break;
      case "orphaned":
        if (!archived) {
          s.status = "orphaned";
          s.orphanReason = "gone";
        }
        break;
    }
  }
  return stats.map((s) => byId.get(s.id)!);
}
