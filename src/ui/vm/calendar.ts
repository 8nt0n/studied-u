// What the Calendar screen shows (mockups Calendar.png / Calendar-2.png, plan §7.2).
// Owned by the Calendar screen agent: refine freely, but keep the shared types in ./common.ts stable.
import type { DayKind, IsoDate, MonthVM } from "./common";

export interface CalendarVM {
  today: IsoDate;
  /** Page title "Calendar". */
  title: string;
  /** Previous, current and next month, top to bottom (Sep, Oct, Nov in the mockup). */
  months: MonthVM[];
  /** Legend at the bottom: "Less" [missed, g1, g2, g3, g4] "More". */
  legend: { lessLabel: string; moreLabel: string; kinds: DayKind[] };
  /** All events referenced by squares (DaySquareVM.eventIds). */
  events: CalendarEventVM[];
  /** Subjects for the "+ Event" form (id = subject slug stored in the note). */
  subjects?: { id: string; name: string }[];
  /** Month shown at the top when the page opens (the list may start earlier; it scrolls). */
  initialMonth?: string;
}

/** The "+ Event" form (plan §7.1: becomes <data>/Events/<date> <title>.md). */
export interface NewEventVM {
  title: string;
  date: IsoDate;
  kind: "exam" | "event";
  subject: string | null;
  description: string;
}

/** One row of the scope editor: a topic (statIds = all stats below) or a stat (statId set). */
export interface ScopeOptionVM {
  id: string;
  label: string;
  mastery: number;
  statIds: string[];
  statId?: string;
  children: ScopeOptionVM[];
}

export interface ScopeEditorVM {
  /** The subject's whole tree; empty when the event has no subject or the subject no stats yet. */
  nodes: ScopeOptionVM[];
  scope: string[];
  /** Why nodes is empty / extra info ("AI scope is being resolved …"). */
  note: string | null;
}

/**
 * Calendar data + writes (Obsidian: event notes in <data>/Events, plan §7.1; preview: in-memory fake).
 * Every write resolves once the note is written; call load() again for the new view model.
 */
export interface CalendarService {
  load(): Promise<CalendarVM>;
  /** Notenpunkte 0–15 into the note's frontmatter (null clears it). */
  setGrade(eventId: string, points: number | null): Promise<void>;
  addEvent(input: NewEventVM): Promise<{ ok: true; id: string } | { ok: false; errors: string[] }>;
  /** Saves images/PDFs into <data>/Events/attachments and embeds them in the note body. Returns the vault paths. */
  upload(eventId: string, files: { name: string; data: ArrayBuffer }[]): Promise<string[]>;
  /** Runs the exam analysis over the attachments (plan §7.3); resolves when it is done, never rejects. */
  analyze?(eventId: string, onProgress: (text: string) => void): Promise<{ ok: boolean; message: string }>;
  scopeEditor(eventId: string): Promise<ScopeEditorVM>;
  setScope(eventId: string, statIds: string[]): Promise<void>;
  /** "Practise pack" (plan §15.4): today's Focus session with only the pack's tasks; `sessionId` = open it now. */
  practisePack?(folder: string): Promise<{ sessionId?: string; message: string }>;
}

export interface CalendarEventVM {
  id: string;
  kind: "exam" | "event";
  /** "Informatik Systeme Test" */
  title: string;
  subject: string | null;
  date: IsoDate;
  /** "Monday" */
  weekday: string;
  /** "26.10.2026" */
  dateLabel: string;
  /** Section heading "User-Description" and the text below it. */
  descriptionLabel: string;
  description: string;
  /** Section heading "Standing" + grey suffix "(aus Stats übernommen)". */
  standingLabel: string;
  standingNote: string;
  /** Scope tree with mastery bars (same tree as the Stats page). */
  standing: StandingNodeVM[];
  /** Notenpunkte 0-15 once entered; null = not graded yet (orange square for past exams). */
  grade: number | null;
  /** Vault paths of uploaded exam PDFs / photos. */
  attachments: string[];
  /** Exam readiness 0..1 (mean R on the exam day over the scope, plan §5.3); null = no scope / not an exam. */
  readiness?: number | null;
  /** Stat ids of the scope (plan §6.2). */
  scope?: string[];
  /** Result of the exam analysis, null = not analyzed yet. */
  analysis?: ExamAnalysisVM | null;
  /** Why Analyze can't run here (no key, not the main device); null = it can. */
  analyzeBlock?: string | null;
  /** Quiz packs made for this exam (plan §15.4), one "Practise pack" button each. */
  packs?: EventPackVM[];
}

export interface EventPackVM {
  /** "packs/2026-12-03 Bio Klausur" */
  folder: string;
  title: string;
  /** Tasks that can be practised (imported, not flagged). */
  tasks: number;
}

/** Panel summary of the exam analysis (plan §7.3). */
export interface ExamAnalysisVM {
  dateLabel: string;
  pages: number;
  legibility: "good" | "partial" | "poor";
  legibilityNote: string;
  points: { got: number; max: number };
  questions: { label: string; got: number | null; max: number | null; summary: string; comment: string | null; operator: string | null }[];
  weak: { text: string; score: number }[];
  /** The app thought you knew these; the exam says no. */
  calibration: { text: string; mastery: number; score: number }[];
  skills: string[];
  tasks: number;
  warnings: string[];
}

export interface StandingNodeVM {
  id: string;
  label: string;
  /** 0..1, drawn as the green bar; the rest of the 100 % is the dotted line. */
  mastery: number;
  /** Open triangle (children visible) vs. closed triangle. */
  expanded: boolean;
  children: StandingNodeVM[];
}
