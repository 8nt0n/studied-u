/** Calendar events and exams are notes in <data>/Events/<date> <title>.md (plan §7.1). */

export type EventType = "exam" | "event";

/** Frontmatter of an event note. */
export interface EventNoteFrontmatter {
  type: EventType;
  /** YYYY-MM-DD. */
  date: string;
  /** Subject id (slug). */
  subject?: string;
  /** Notenpunkte 0–15, filled in after the exam. */
  grade?: number | null;
  /** Stat IDs in the exam scope. */
  scope?: string[];
}

export interface EventNote extends EventNoteFrontmatter {
  /** Vault path of the note. */
  path: string;
  /** Title from the file name ("Informatik Systeme Test"). */
  title: string;
  /** Note body (the scope description in your words). */
  body: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Checks raw frontmatter (as Obsidian's metadata cache gives it). Returns null if it isn't an event. */
export function parseEventFrontmatter(raw: unknown): EventNoteFrontmatter | null {
  if (!raw || typeof raw !== "object") return null;
  const fm = raw as Record<string, unknown>;
  if (fm.type !== "exam" && fm.type !== "event") return null;
  const date = fm.date instanceof Date ? fm.date.toISOString().slice(0, 10) : String(fm.date ?? "");
  if (!DATE_RE.test(date)) return null;
  const out: EventNoteFrontmatter = { type: fm.type, date };
  if (typeof fm.subject === "string" && fm.subject.trim()) out.subject = fm.subject.trim();
  // Notenpunkte are whole numbers 0–15; "" (a cleared property) must not read as 0.
  const grade = typeof fm.grade === "number" ? fm.grade : typeof fm.grade === "string" && fm.grade.trim() ? Number(fm.grade) : NaN;
  out.grade = Number.isInteger(grade) && grade >= 0 && grade <= 15 ? grade : null;
  if (Array.isArray(fm.scope)) out.scope = fm.scope.map(String).filter((s) => s.length > 0);
  return out;
}

/** "Events/2026-10-26 Informatik Systeme Test.md" → { date, title }. */
export function parseEventFileName(path: string): { date: string; title: string } | null {
  const name = path.split("/").pop() ?? "";
  const m = /^(\d{4}-\d{2}-\d{2}) (.+)\.md$/.exec(name);
  return m ? { date: m[1]!, title: m[2]! } : null;
}
