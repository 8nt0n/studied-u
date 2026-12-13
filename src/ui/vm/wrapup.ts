// Wrap-Up (plan §6.5): the week from the logs, then the journal questions. No mockup; style of the Calendar pages.
import type { JournalAnswers } from "../../core/reflection/journal";
import type { ScopeOptionVM } from "./calendar";
import type { IsoDate } from "./common";

export type { JournalAnswers };

export interface WeekTileVM {
  label: string;
  value: string;
  sub?: string;
}

export interface WeekChangeVM {
  id: string;
  text: string;
  before: number;
  after: number;
}

export interface WrapupVM {
  day: IsoDate;
  /** "2026-W44" */
  week: string;
  /** "25.10. – 31.10.2026" */
  rangeLabel: string;
  tiles: WeekTileVM[];
  gains: WeekChangeVM[];
  losses: WeekChangeVM[];
  /** Answers of a saved Wrap-Up of that week, else empty. */
  answers: JournalAnswers;
  /** Hand-picked or resolved focus stats. */
  focusStatIds: string[];
  focusLabel: string;
  /** Topic tree for picking the focus by hand. */
  tree: ScopeOptionVM[];
  /** With a key the focus answer can become stats; without one it has to be picked from the tree. */
  hasAiKey: boolean;
  alreadyDone: boolean;
}

export interface WrapupInput extends JournalAnswers {
  focusStatIds: string[];
}

export interface WrapupResult {
  /** Vault path of the journal note. */
  notePath: string;
  /** What happens with the focus, one sentence. */
  focusMessage: string;
}

export interface WrapupService {
  /** Default day = today. Rejects for a day that hasn't come yet. */
  load(day?: IsoDate): Promise<WrapupVM>;
  save(day: IsoDate, input: WrapupInput): Promise<WrapupResult>;
  openNote(path: string): void;
}
