// View-model types used by MORE THAN ONE screen (Home's mini calendar reuses the Calendar squares,
// Home and Session both show sessions). Several screen agents depend on this file: extend it
// (new optional fields) rather than renaming or removing things.

/** ISO date "2026-10-23" (local calendar day; the app's day starts at 04:00, plan §8.2). */
export type IsoDate = string;

/** The five session types (plan §6). Internally one runner, separate in the UI. */
export type SessionKind = "daily" | "testprep" | "repeatly" | "focus" | "wrapup";

/**
 * Color class of one calendar square (plan §7.2, tokens in tokens.css):
 * missed -> --su-missed, g1..g4 -> --su-g1..--su-g4 (share of the planned work done; g4 = all + extra),
 * grade-open -> --su-grade-open (past test without a grade), today -> --su-today,
 * exam -> --su-exam (future exam), future -> --su-future.
 */
export type DayKind = "missed" | "g1" | "g2" | "g3" | "g4" | "grade-open" | "today" | "exam" | "future";

export interface DaySquareVM {
  date: IsoDate;
  /** Day of month, 1-31. */
  day: number;
  kind: DayKind;
  /** Calendar events on this day (ids into CalendarVM.events). More than one -> selector first (plan §7.2). */
  eventIds: string[];
  /** A past test whose grade was entered: colored by the grade, plus a small marker. */
  graded?: boolean;
}

export interface MonthVM {
  /** "2026-10" */
  key: string;
  /** "Oct" */
  label: string;
  /** Month circle 0-100; null = no past days yet (the mockup shows "Nov · %" with a grey ring). */
  score: number | null;
  /** Rows of 10 squares as in Calendar.png; a 31st day stays on the third row (11 squares). */
  rows: DaySquareVM[][];
}

export interface QuoteVM {
  text: string;
  /** Shown after "~", exactly as displayed (Home: "Seneca", Daily: "ARISTOTLE"). */
  author: string;
}

/** Music player at the top right of Home and Calendar (plan §8.5). */
export interface MusicVM {
  title: string;
  /** Folder name under Studied.u/music/, e.g. "lofi", "white-noise". */
  category: string;
  /** Vault path of the cover image, or null (draw a placeholder). Resolve with services.resourceUrl(). */
  coverPath: string | null;
  playing: boolean;
  /** Bar heights 0..1 for the small waveform under the play button. */
  waveform: number[];
  /** What the picker lists when the cover is tapped: folders under Studied.u/music/ + generated noise (plan §8.5). */
  library?: MusicCategoryVM[];
}

/** One folder of the music picker ("lofi", "rain", ...) or the generated noises. */
export interface MusicCategoryVM {
  /** Folder name under Studied.u/music/, or "noise" for the generated white/pink/brown noise. */
  id: string;
  /** Group title in the picker: "Lofi", "Rain", "Noise". */
  label: string;
  tracks: MusicTrackVM[];
}

export interface MusicTrackVM {
  /** File name without extension, shown as is: "Lofi Study". */
  title: string;
  /** Category id (becomes MusicVM.category once picked). */
  category: string;
  /** Vault path of <title>.jpg, or null (placeholder cover). */
  coverPath: string | null;
  /** Generated in code (white/pink/brown noise), no file. */
  generated: boolean;
}

/** What the music player shows (MusicService.state). */
export interface MusicStateVM {
  track: MusicTrackVM;
  playing: boolean;
  /** 0..1. */
  volume: number;
  /** A file that wouldn't play. */
  error: string | null;
  /** AudioContext.state, "none" before the first tap ("suspended" = the system holds it back). */
  audioContext: string;
}

/** The player of the plugin: lives outside the pages, so it keeps playing when they change (src/ui/music/engine.ts). */
export interface MusicService {
  readonly state: MusicStateVM;
  /** fn gets the state now and after every change. Returns the unsubscribe. */
  subscribe(fn: (state: MusicStateVM) => void): () => void;
  library(): Promise<MusicCategoryVM[]>;
  pick(track: MusicTrackVM): void;
  toggle(): void;
  setVolume(volume: number): void;
  /** Analyser bins (0..255) for the waveform; null while silent. */
  levels(): Uint8Array | null;
}

/** File name of a Fluent Emoji 3D PNG in the icon folder, e.g. "fire_3d.png". Resolve with services.iconUrl(). */
export type EmojiFile = string;
