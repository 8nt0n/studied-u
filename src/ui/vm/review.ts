// Review inbox (plan §3.3 step 3): one card per note, source blocks left, proposed stats right.
import type { StatKind, StatTier } from "../../core/model/stat";

export interface ReviewStatVM {
  text: string;
  kind: StatKind;
  tier: StatTier;
}

export interface ReviewBlockVM {
  /** Block text hash: identifies the proposal. */
  hash: string;
  /** paragraph | listItem | table | callout | blockquote */
  kind: string;
  /** Plain block text (normalized, no markers). */
  text: string;
  headingPath: string[];
  stats: ReviewStatVM[];
}

export interface ReviewNoteVM {
  /** Vault path. */
  file: string;
  /** File name without .md. */
  title: string;
  subjectName: string;
  areaName: string | null;
  blocks: ReviewBlockVM[];
  /** Flashcards the AI linked to these proposals. */
  cardLinks: number;
}

/** A calc mistake that came up twice in 14 days (plan §15.6): proposed as a skill stat. */
export interface MistakeProposalVM {
  key: string;
  subjectName: string;
  category: string;
  /** The skill stat's text. */
  text: string;
  count: number;
}

export interface ReviewVM {
  /** Accepting writes IDs into notes: main device only. */
  canWrite: boolean;
  /** Why the buttons are disabled (null when canWrite). */
  readOnlyReason: string | null;
  notes: ReviewNoteVM[];
  /** Repeated calculation mistakes, newest first. */
  mistakes: MistakeProposalVM[];
}

export interface AcceptSummary {
  created: number;
  /** Blocks whose text changed meanwhile (dropped, re-extracted). */
  stale: number;
  /** Blocks kept in the inbox because the note was being edited (anchor not placed; accept again). */
  retry?: number;
}

export interface ReviewService {
  load(): Promise<ReviewVM>;
  /** Number of pending blocks (badge on Stats/Settings). */
  count(): Promise<number>;
  /** Stores edited proposals of one block (text, tier, deleted stats). */
  save(file: string, hash: string, stats: ReviewStatVM[]): Promise<void>;
  /** Accepts the given blocks (all when omitted): writes anchors + creates stats. */
  accept(file: string, hashes?: string[]): Promise<AcceptSummary>;
  /** Rejects blocks; they come back only when their text changes. */
  reject(file: string, hashes: string[]): Promise<void>;
  /** Adds a repeated mistake as a skill stat (Skills.md); returns a status line. */
  acceptMistake(key: string): Promise<string>;
  /** "Not now": only mistakes after this count again. */
  declineMistake(key: string): Promise<void>;
  /** Called when the inbox may have changed (an extraction finished). Returns unsubscribe. */
  subscribe(fn: () => void): () => void;
}
