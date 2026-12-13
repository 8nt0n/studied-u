// Review inbox (plan §3.3 step 3): AI stat proposals per note, persisted in <data>/inbox/<hash of the path>.json so
// they survive restarts and can be reviewed any time. One file per note; written only by the main device (which is
// also the only one that runs extraction and writes anchors).
// `seen` remembers blocks that must not be proposed again: rejected ones and ones the AI found nothing in. The key
// is the block's text hash, so an edited block is proposed again.

import type { StatKind, StatTier } from "../model/stat";
import type { Block, BlockKind } from "../scan/blocks";
import { hashText } from "../scan/hash";
import { joinPath, type StorageAdapter } from "../storage/adapter";
import { type JsonSpec, readJson, writeJson } from "../storage/json";
import { NotMainDeviceError } from "./store";

export const INBOX_DIR = "inbox";

export interface ProposedStat {
  text: string;
  kind: StatKind;
  tier: StatTier;
}

export interface ProposalBlock {
  /** Block text hash when proposed (identifies the block; stale once the text changes). */
  hash: string;
  kind: BlockKind;
  startLine: number;
  endLine: number;
  /** Normalized block text (shown on the left of the inbox card). */
  text: string;
  headingPath: string[];
  /** Set when the block already has an anchor (re-anchored copy, untracked anchor): accept writes nothing. */
  anchor?: string;
  stats: ProposedStat[];
}

export interface ProposedCardLink {
  /** Card key (`file#hash`, core/import/cards.ts). */
  card: string;
  question: string;
  /** Ids of accepted stats the card tests. */
  existing: string[];
  /** Proposed stats the card tests: block hash + index into that block's `stats`. */
  proposed: { block: string; index: number }[];
}

export type SeenReason = "rejected" | "empty";

export interface InboxNote {
  file: string;
  subject: string;
  area: string | null;
  /** ISO time of the last extraction. */
  updated: string;
  /** Pending proposals in note order. */
  blocks: ProposalBlock[];
  cardLinks: ProposedCardLink[];
  /** Block hash → why it is not proposed again. */
  seen: Record<string, SeenReason>;
}

export const INBOX_SPEC: JsonSpec<InboxNote | null> = {
  version: 1,
  defaults: () => null,
  normalize: (d) => {
    if (!d || typeof d !== "object") return null;
    const n = d as Partial<InboxNote>;
    if (typeof n.file !== "string") return null;
    return {
      file: n.file,
      subject: typeof n.subject === "string" ? n.subject : "",
      area: typeof n.area === "string" ? n.area : null,
      updated: typeof n.updated === "string" ? n.updated : "",
      blocks: Array.isArray(n.blocks) ? n.blocks : [],
      cardLinks: Array.isArray(n.cardLinks) ? n.cardLinks : [],
      seen: n.seen && typeof n.seen === "object" ? n.seen : {},
    };
  },
};

export function inboxPath(file: string): string {
  return joinPath(INBOX_DIR, `${hashText(file)}.json`);
}

export function emptyInbox(file: string, subject: string, area: string | null): InboxNote {
  return { file, subject, area, updated: "", blocks: [], cardLinks: [], seen: {} };
}

/** Hashes the extraction must not send again (pending proposals + seen). */
export function skipHashes(note: InboxNote | null): Set<string> {
  if (!note) return new Set();
  return new Set([...note.blocks.map((b) => b.hash), ...Object.keys(note.seen)]);
}

export function proposalFromBlock(b: Block, stats: ProposedStat[]): ProposalBlock {
  const p: ProposalBlock = {
    hash: b.hash,
    kind: b.kind,
    startLine: b.startLine,
    endLine: b.endLine,
    text: b.text,
    headingPath: [...b.headingPath],
    stats,
  };
  if (b.anchor) p.anchor = b.anchor;
  return p;
}

export interface ExtractionMerge {
  /** Blocks that were sent to the AI. */
  sent: readonly Block[];
  /** Stats per sent block hash (missing / empty = nothing to learn). */
  stats: ReadonlyMap<string, ProposedStat[]>;
  cardLinks: readonly ProposedCardLink[];
  /** Hashes of all current blocks of the note (pending proposals for other hashes are stale and dropped). */
  current: ReadonlySet<string>;
  at: string;
}

/** Adds an extraction result to the note's inbox (pure; returns a new object). */
export function mergeExtraction(prev: InboxNote, m: ExtractionMerge): InboxNote {
  const blocks = prev.blocks.filter((b) => m.current.has(b.hash) && !m.sent.some((s) => s.hash === b.hash));
  const seen = { ...prev.seen };
  for (const b of m.sent) {
    const stats = m.stats.get(b.hash) ?? [];
    if (stats.length) {
      blocks.push(proposalFromBlock(b, stats));
      delete seen[b.hash];
    } else seen[b.hash] = "empty";
  }
  blocks.sort((a, b) => a.startLine - b.startLine);
  const pending = new Set(blocks.map((b) => b.hash));
  // Card links: new ones replace old ones for the same card; references to dropped proposals are removed.
  const links = new Map<string, ProposedCardLink>();
  for (const l of [...prev.cardLinks, ...m.cardLinks]) links.set(l.card, { ...l, proposed: [...l.proposed], existing: [...l.existing] });
  const cardLinks = pruneLinks([...links.values()], blocks).filter((l) => l.existing.length || l.proposed.some((p) => pending.has(p.block)));
  return { ...prev, blocks, seen, cardLinks, updated: m.at };
}

function pruneLinks(links: ProposedCardLink[], blocks: readonly ProposalBlock[]): ProposedCardLink[] {
  const count = new Map(blocks.map((b) => [b.hash, b.stats.length]));
  return links.map((l) => ({ ...l, proposed: l.proposed.filter((p) => p.index < (count.get(p.block) ?? 0)) }));
}

/** Drops a pending block and remembers it as rejected (until its text changes). */
export function rejectBlock(note: InboxNote, hash: string): InboxNote {
  const blocks = note.blocks.filter((b) => b.hash !== hash);
  return {
    ...note,
    blocks,
    seen: { ...note.seen, [hash]: "rejected" },
    cardLinks: note.cardLinks.map((l) => ({ ...l, proposed: l.proposed.filter((p) => p.block !== hash) })),
  };
}

/** Replaces a pending block's stats (Review inbox edit: delete one, change text, switch core ↔ detail). */
export function editProposal(note: InboxNote, hash: string, stats: ProposedStat[]): InboxNote {
  if (!stats.length) return rejectBlock(note, hash);
  const blocks = note.blocks.map((b) => (b.hash === hash ? { ...b, stats: stats.map((s) => ({ ...s })) } : b));
  return { ...note, blocks, cardLinks: pruneLinks(note.cardLinks, blocks) };
}

/**
 * Removes accepted blocks and turns card links to their stats into `existing` links.
 * `ids`: block hash → the new stat ids, in the order of that block's proposed stats.
 * Returns the new note and the card links ready to write into stats.json.
 */
export function markAccepted(note: InboxNote, ids: ReadonlyMap<string, string[]>): { note: InboxNote; links: Map<string, string[]> } {
  const out = new Map<string, string[]>();
  const cardLinks: ProposedCardLink[] = [];
  for (const l of note.cardLinks) {
    const resolved: string[] = [];
    const rest = l.proposed.filter((p) => {
      const got = ids.get(p.block)?.[p.index];
      if (got) resolved.push(got);
      return !ids.has(p.block);
    });
    const ready = [...l.existing, ...resolved];
    if (ready.length) out.set(l.card, ready);
    // Links to already accepted stats are written now; only links to still pending proposals stay.
    if (rest.length) cardLinks.push({ ...l, existing: [], proposed: rest });
  }
  return { note: { ...note, blocks: note.blocks.filter((b) => !ids.has(b.hash)), cardLinks }, links: out };
}

/** Card key with its note path swapped (card keys are `file#hash`, core/import/cards.ts). */
function movedCardKey(key: string, from: string, to: string): string {
  return key.startsWith(`${from}#`) ? `${to}${key.slice(from.length)}` : key;
}

/**
 * The inbox of a renamed/moved note under its new path: `file` and card keys rewritten, merged into what the new
 * path already has (its own pending proposals and `seen` win on the same block hash). Pure.
 */
export function moveInbox(old: InboxNote, to: string, existing: InboxNote | null): InboxNote {
  const moved: InboxNote = {
    ...old,
    file: to,
    cardLinks: old.cardLinks.map((l) => ({ ...l, card: movedCardKey(l.card, old.file, to) })),
  };
  if (!existing) return moved;
  const have = new Set(existing.blocks.map((b) => b.hash));
  const blocks = [...existing.blocks, ...moved.blocks.filter((b) => !have.has(b.hash))].sort((a, b) => a.startLine - b.startLine);
  const links = new Map(moved.cardLinks.map((l) => [l.card, l]));
  for (const l of existing.cardLinks) links.set(l.card, l);
  return {
    ...existing,
    updated: existing.updated > moved.updated ? existing.updated : moved.updated,
    blocks,
    cardLinks: [...links.values()],
    seen: { ...moved.seen, ...existing.seen },
  };
}

export class InboxStore {
  constructor(
    private readonly storage: StorageAdapter,
    private readonly isMain: () => boolean,
  ) {}

  get(file: string): Promise<InboxNote | null> {
    return readJson(this.storage, inboxPath(file), INBOX_SPEC);
  }

  async put(note: InboxNote): Promise<void> {
    if (!this.isMain()) throw new NotMainDeviceError("the Review inbox");
    await writeJson(this.storage, inboxPath(note.file), note, INBOX_SPEC);
  }

  /**
   * Moves a note's inbox to its new path (rename/move). The old file is overwritten with an empty envelope instead
   * of deleted: a tombstone syncs reliably, a deletion may be undone by the sync. Returns the moved inbox, or null if
   * the old path had none. Main device only.
   */
  async move(from: string, to: string): Promise<InboxNote | null> {
    if (from === to) return this.get(from);
    const old = await this.get(from);
    if (!old) return null;
    const merged = moveInbox(old, to, await this.get(to));
    await this.put(merged);
    await writeJson(this.storage, inboxPath(from), null, INBOX_SPEC);
    return merged;
  }

  /** Every inbox note (for the Review page); notes without pending proposals are skipped unless `all`. */
  async list(all = false): Promise<InboxNote[]> {
    const { files } = await this.storage.list(INBOX_DIR);
    const out: InboxNote[] = [];
    for (const f of files) {
      if (!f.endsWith(".json")) continue;
      try {
        const n = await readJson(this.storage, f, INBOX_SPEC);
        if (n && (all || n.blocks.length)) out.push(n);
      } catch (e) {
        console.warn(`[studied-u] skipping broken inbox file ${f}`, e);
      }
    }
    return out.sort((a, b) => a.file.localeCompare(b.file));
  }
}
