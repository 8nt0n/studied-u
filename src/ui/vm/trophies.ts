// Trophies page (plan §8.4): earned trophies with date, locked ones with the how-to text.
import type { EmojiFile } from "./common";

export interface TrophyVM {
  name: string;
  description: string;
  icon: EmojiFile;
  /** "25.10.2026"; null = locked. */
  dateLabel: string | null;
}

export interface TrophiesVM {
  earned: TrophyVM[];
  locked: TrophyVM[];
}

export interface TrophyService {
  load(): Promise<TrophiesVM>;
  /** Calls fn with each newly earned trophy (the toast). Returns the unsubscribe. */
  subscribe(fn: (trophy: TrophyVM) => void): () => void;
}
