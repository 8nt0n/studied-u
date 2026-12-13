/** Atomic stats (plan §3.2). Definitions only: the learning state is computed from the logs (§5). */

export type StatKind = "begriff" | "zusammenhang" | "ablauf" | "formel" | "methode" | "fakt" | "skill";
export type StatTier = "core" | "detail";
export type StatStatus = "active" | "check" | "orphaned" | "archived";

export interface AtomicStat {
  /** "k3x9qa", permanent, never reused. */
  id: string;
  /** "su-k3x9qa", block ID in the vault. */
  anchor: string;
  /** Last known vault path (only a cache, the anchor is the truth). */
  file: string;
  /** "Kann die vier Quadranten des Spiralmodells nennen und erklären". */
  text: string;
  kind: StatKind;
  /** core = needed until the Abi, detail = needed for one exam. */
  tier: StatTier;
  /** Hash of the block text when it was last checked. */
  sourceHash: string;
  status: StatStatus;
  /** ISO date. */
  created: string;
  /** Subject id (slug, see core/subjects.ts). Derived from `file`, cached for convenience. */
  subject?: string;
  /** Lernbereich id within the subject (core/subjects.ts), cached like `subject`. */
  area?: string;
  /**
   * Why the stat is orphaned: "gone" = anchor vanished, "verify" = the AI check said the block no longer teaches it
   * (the anchor is still there, so reconcile must not restore it until the text changes again).
   */
  orphanReason?: "gone" | "verify";
}

/** stats.json content (written only by the main device). */
export interface StatsFile {
  stats: AtomicStat[];
  /** Flashcard → the stat(s) it tests (plan §4.3): card key (`file#hash`, core/import/cards.ts) → stat ids. */
  cardLinks: Record<string, string[]>;
}
