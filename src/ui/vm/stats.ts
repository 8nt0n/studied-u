// Stats page (plan §8.3): subject tabs, tree Lernbereich → topic path → stats with mastery, counts, due.
import type { OverviewNode, OverviewStat, OverviewSubject } from "../../core/stats/overview";

export type { OverviewNode, OverviewStat, OverviewSubject };

export interface StatsVM {
  subjects: OverviewSubject[];
  /** Pending Review inbox blocks (shows the "Review" button with a badge when > 0). */
  reviewCount: number;
  /** Where the mastery numbers come from, shown small under the tree. */
  masterySource: string;
}

export interface StatsService {
  load(): Promise<StatsVM>;
  /** Opens the note at the stat's block (Obsidian: openLinkText(file#^anchor)). */
  openStat(stat: Pick<OverviewStat, "file" | "anchor">): void;
  /**
   * "Focus on this" on a topic / Lernbereich node id (or a stat id): writes a Focus session file (plan §6.4).
   * `sessionId` is set when it starts now (the screen opens it).
   */
  focus(nodeId: string, opts?: FocusOptions): Promise<FocusResult>;
}

export interface FocusOptions {
  /** "now" (default), "tomorrow" or a study day YYYY-MM-DD. */
  when?: "now" | "tomorrow" | string;
  /** Repeat on N consecutive days (default 1). */
  repeatDays?: number;
}

export interface FocusResult {
  message: string;
  /** Run id to open right away (start now). */
  sessionId?: string;
}
