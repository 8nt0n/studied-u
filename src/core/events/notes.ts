// Event notes (plan §7.1): <data>/Events/<YYYY-MM-DD> <title>.md, one file per event, frontmatter
// {type, date, subject, grade, scope} + the user's description as the body. Pure: parse/serialize, file names,
// validation, day/range queries, attachment embeds. The Obsidian side is src/obsidian/events.ts.

import { addDays, calendarDay, diffDays } from "../clock";
import { parseEventFileName, parseEventFrontmatter, type EventNote, type EventNoteFrontmatter, type EventType } from "../model/event";

/** Folders relative to the data folder. */
export const EVENTS_FOLDER = "Events";
export const ATTACHMENTS_FOLDER = "Events/attachments";

export interface EventRecord extends EventNote {
  /** File name without ".md" ("2026-10-26 Informatik Systeme Test"): stable route id. */
  id: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date "YYYY-MM-DD". */
export function isIsoDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// ---- frontmatter ------------------------------------------------------------------------------------------------

/** Splits "---\n…\n---\n" off the text. yaml = null when there is no frontmatter. */
export function splitFrontmatter(text: string): { yaml: string | null; body: string } {
  const t = text.replace(/^\uFEFF/, "");
  // The closing --- must be a line of its own ("note: x---" inside the YAML does not end it).
  const m = /^---\r?\n((?:[^\n]*\n)*?)---[ \t]*(?:\r?\n|$)/.exec(t);
  if (!m) return { yaml: null, body: t };
  return { yaml: m[1].replace(/\r?\n$/, ""), body: t.slice(m[0].length).replace(/^\r?\n/, "") };
}

function scalar(raw: string): unknown {
  const v = raw.trim();
  if (v === "" || v === "~" || v === "null") return null;
  if (v === "true" || v === "false") return v === "true";
  if (/^".*"$/.test(v)) {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      return v.slice(1, -1);
    }
  }
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v.replace(/\s+#.*$/, "");
}

/**
 * The YAML subset event notes use: `key: scalar`, `key: [a, b]`, `key:` followed by `  - item` lines. Other keys
 * (nested maps etc.) are skipped. Obsidian's processFrontMatter writes exactly these shapes.
 */
export function parseFrontmatterYaml(yaml: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let listKey: string | null = null;
  for (const line of yaml.split(/\r?\n/)) {
    const item = /^\s*-\s*(.*)$/.exec(line);
    if (item && listKey) {
      const arr = (Array.isArray(out[listKey]) ? out[listKey] : []) as unknown[];
      arr.push(scalar(item[1]));
      out[listKey] = arr;
      continue;
    }
    const kv = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(line);
    if (!kv) {
      if (!/^\s/.test(line)) listKey = null;
      continue;
    }
    const key = kv[1];
    const rest = kv[2].trim();
    listKey = null;
    if (rest === "") {
      out[key] = null;
      listKey = key;
    } else if (/^\[.*\]$/.test(rest)) {
      const inner = rest.slice(1, -1).trim();
      out[key] = inner ? inner.split(",").map((s) => scalar(s)).filter((s) => s !== null) : [];
    } else out[key] = scalar(rest);
  }
  return out;
}

/** Event note from its path (vault- or data-relative) and text; rawFrontmatter (metadataCache) wins if given. */
export function parseEventNote(path: string, text: string, rawFrontmatter?: unknown): EventRecord | null {
  const name = parseEventFileName(path);
  if (!name) return null;
  const { yaml, body } = splitFrontmatter(text);
  const fm = parseEventFrontmatter(rawFrontmatter ?? (yaml === null ? null : parseFrontmatterYaml(yaml)));
  if (!fm) return null;
  const file = path.split("/").pop()!;
  return { ...fm, path, title: name.title, body: body.trim(), id: file.replace(/\.md$/i, "") };
}

export function yamlString(s: string): string {
  return /^[\w.\-äöüÄÖÜß ]+$/.test(s) && !/^(true|false|null|-?\d+(\.\d+)?)$/.test(s) && s.trim() === s ? s : JSON.stringify(s);
}

/** Full note text for a new event. grade stays empty until entered; scope is always written (maybe []). */
export function serializeEventNote(fm: EventNoteFrontmatter, body: string): string {
  const lines = ["---", `type: ${fm.type}`, `date: ${fm.date}`];
  if (fm.subject) lines.push(`subject: ${yamlString(fm.subject)}`);
  lines.push(`grade:${fm.grade === null || fm.grade === undefined ? "" : ` ${fm.grade}`}`);
  const scope = fm.scope ?? [];
  if (scope.length) lines.push("scope:", ...scope.map((id) => `  - ${yamlString(id)}`));
  else lines.push("scope: []");
  lines.push("---");
  const text = body.trim();
  return `${lines.join("\n")}\n${text ? `${text}\n` : ""}`;
}

// ---- file names -------------------------------------------------------------------------------------------------

/** Title usable in a file name: no path/link characters, single spaces, ≤ 80 chars. */
export function safeTitle(title: string): string {
  return title
    .normalize("NFC")
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
}

/** "Events/2026-10-26 Informatik Systeme Test.md" (relative to the data folder). */
export function eventNotePath(date: string, title: string): string {
  return `${EVENTS_FOLDER}/${date} ${safeTitle(title)}.md`;
}

/** Direct child note of the Events folder (attachments and subfolders are not events). relPath: data-relative. */
export function isEventNotePath(relPath: string): boolean {
  if (!relPath.startsWith(`${EVENTS_FOLDER}/`) || !/\.md$/i.test(relPath)) return false;
  return !relPath.slice(EVENTS_FOLDER.length + 1).includes("/");
}

/** Attachment file name "<event id> - <original>", unique against `taken` ("… (2).pdf"). */
export function attachmentFileName(eventId: string, original: string, taken: ReadonlySet<string>): string {
  const clean = original.normalize("NFC").replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim() || "file";
  const dot = clean.lastIndexOf(".");
  const stem = `${eventId} - ${dot > 0 ? clean.slice(0, dot) : clean}`;
  const ext = dot > 0 ? clean.slice(dot) : "";
  let name = `${stem}${ext}`;
  for (let n = 2; taken.has(name); n++) name = `${stem} (${n})${ext}`;
  return name;
}

/** Appends `![[path]]` embeds (vault paths) to a note's text; embeds already present are skipped. */
export function appendEmbeds(text: string, vaultPaths: readonly string[]): string {
  const add = vaultPaths.filter((p) => !text.includes(`![[${p}]]`)).map((p) => `![[${p}]]`);
  if (!add.length) return text;
  const base = text.replace(/\s*$/, "");
  return `${base}\n\n${add.join("\n")}\n`;
}

/** Embedded files of a body (`![[…]]`, alias/heading parts removed). */
export function embedsOf(body: string): string[] {
  return [...body.matchAll(/!\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)].map((m) => m[1].trim());
}

/** Heading of the exam analysis in an event note (plan §7.3). */
export const ANALYSIS_HEADING = "## Analyse";

/** Ends the generated section: whatever follows, also under the same heading, is the user's. */
export const ANALYSIS_END = "<!-- studied-u:analyse-ende -->";
/** First line of a section from before ANALYSIS_END existed. */
const OLD_SECTION_START = /^[\d.,]+ von [\d.,]+ Punkten/;

/**
 * Splits a body into everything else and the generated "## Analyse" section. A heading of that name the user wrote
 * himself stays in `rest`. Embeds inside the section stay in `rest`.
 */
export function splitAnalysis(body: string): { rest: string; section: string | null } {
  const lines = body.split(/\r?\n/);
  const isHead = (l: string) => l.trim() === ANALYSIS_HEADING;
  const mark = lines.findIndex((l) => l.trim() === ANALYSIS_END);
  let start = mark >= 0 ? lines.slice(0, mark).map(isHead).lastIndexOf(true) : -1;
  let end = start >= 0 ? mark : -1;
  if (start < 0) {
    start = lines.findIndex((l, i) => isHead(l) && OLD_SECTION_START.test(lines.slice(i + 1).find((x) => x.trim())?.trim() ?? ""));
    if (start < 0) return { rest: body, section: null };
    end = lines.findIndex((l, i) => i > start && /^#{1,2} /.test(l));
    if (end < 0) end = lines.length;
  }
  const inside = lines.slice(start, end);
  const isEmbed = (l: string) => /^\s*!\[\[[^\]]+\]\]\s*$/.test(l);
  const rest = [...lines.slice(0, start), ...inside.filter(isEmbed), ...lines.slice(end + (mark >= 0 && end === mark ? 1 : 0))].join("\n").replace(/\s*$/, "");
  return { rest: rest ? `${rest}\n` : "", section: inside.filter((l) => !isEmbed(l)).join("\n").trim() };
}

/** Puts `section` (starting with the heading) at the end of a whole note, replacing the older generated one. */
export function withAnalysis(text: string, section: string): string {
  const { rest } = splitAnalysis(text);
  return `${rest.replace(/\s*$/, "")}\n\n${section.trim()}\n${ANALYSIS_END}\n`;
}

/** Body without embed lines and the analysis (the panel shows the description; attachments are listed separately). */
export function descriptionOf(body: string): string {
  return splitAnalysis(body)
    .rest.split(/\r?\n/)
    .filter((l) => !/^\s*!\[\[[^\]]+\]\]\s*$/.test(l))
    .join("\n")
    .trim();
}

// ---- new events -------------------------------------------------------------------------------------------------

export interface NewEventInput {
  title: string;
  date: string;
  type: EventType;
  subject?: string | null;
  description?: string;
}

/** Problems with a new event (empty = ok). `existing` = ids already taken (same date + title). */
export function validateNewEvent(input: NewEventInput, existing: ReadonlySet<string> = new Set()): string[] {
  const errors: string[] = [];
  const title = safeTitle(input.title ?? "");
  if (!title) errors.push("Enter a title.");
  if (!isIsoDate(input.date ?? "")) errors.push("Enter a valid date.");
  if (input.type !== "exam" && input.type !== "event") errors.push("Pick exam or event.");
  if (input.type === "exam" && !input.subject) errors.push("Pick the exam's subject.");
  if (title && isIsoDate(input.date ?? "") && existing.has(`${input.date} ${title}`)) errors.push("An event with this title already exists on that day.");
  return errors;
}

/** New body with this description; the embedded attachments stay. */
export function withDescription(body: string, description: string): string {
  const d = description.trim();
  const next = appendEmbeds(d ? `${d}\n` : "", embedsOf(body));
  const { section } = splitAnalysis(body);
  return section ? withAnalysis(next, section) : next;
}

/** The id an event gets when title or date change, and what is wrong with it. */
export function renamedEvent(e: Pick<EventRecord, "id" | "title" | "date">, patch: { title?: string; date?: string }, existing: ReadonlySet<string>): { id: string; errors: string[] } {
  const title = safeTitle(patch.title ?? e.title);
  const date = patch.date ?? e.date;
  const id = `${date} ${title}`;
  const errors: string[] = [];
  if (!title) errors.push("Enter a title.");
  if (!isIsoDate(date)) errors.push("Enter a valid date.");
  if (id !== e.id && existing.has(id)) errors.push("An event with this title already exists on that day.");
  return { id, errors };
}

/** Path + text of a new event note. */
export function newEventNote(input: NewEventInput): { path: string; text: string } {
  const fm: EventNoteFrontmatter = { type: input.type, date: input.date, grade: null, scope: [] };
  if (input.subject) fm.subject = input.subject;
  return { path: eventNotePath(input.date, input.title), text: serializeEventNote(fm, input.description ?? "") };
}

// ---- queries ----------------------------------------------------------------------------------------------------

function byDate(a: EventRecord, b: EventRecord): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : a.title.localeCompare(b.title, "de");
}

export function sortEvents(events: readonly EventRecord[]): EventRecord[] {
  return [...events].sort(byDate);
}

export function eventsOn(events: readonly EventRecord[], day: string): EventRecord[] {
  return sortEvents(events.filter((e) => e.date === day));
}

/** Events with from ≤ date ≤ to. */
export function eventsBetween(events: readonly EventRecord[], from: string, to: string): EventRecord[] {
  return sortEvents(events.filter((e) => e.date >= from && e.date <= to));
}

/** Day → event ids (sorted), for the calendar squares. */
export function eventIdsByDay(events: readonly EventRecord[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const e of sortEvents(events)) out.set(e.date, [...(out.get(e.date) ?? []), e.id]);
  return out;
}

/** Exams for core squareKind (calendar.ts ExamDay). */
export function examDays(events: readonly EventRecord[]): { date: string; grade: number | null }[] {
  return events.filter((e) => e.type === "exam").map((e) => ({ date: e.date, grade: e.grade ?? null }));
}

/**
 * Events from today on (today = 0 days left), soonest first. Pass the current time (a Date) to count by the calendar
 * date: an exam's date is a calendar date, so at 00:30 on the exam day it is today, not tomorrow (the 04:00 study day
 * would still say yesterday).
 */
export function upcomingEvents(events: readonly EventRecord[], now: string | Date, o: { limit?: number; within?: number } = {}): { event: EventRecord; daysLeft: number }[] {
  const today = typeof now === "string" ? now : calendarDay(now);
  const to = o.within === undefined ? "9999-12-31" : addDays(today, o.within);
  return eventsBetween(events, today, to)
    .slice(0, o.limit ?? Infinity)
    .map((event) => ({ event, daysLeft: diffDays(today, event.date) }));
}

/** A past exam without Notenpunkte (orange square). */
export function needsGrade(e: Pick<EventRecord, "type" | "date" | "grade">, today: string): boolean {
  return e.type === "exam" && e.date < today && (e.grade === null || e.grade === undefined);
}

/** "12" → 12; anything but a whole number 0–15 → null. */
export function parseGradeInput(input: string): number | null {
  const t = input.trim();
  if (!/^\d{1,2}$/.test(t)) return null;
  const v = Number(t);
  return v <= 15 ? v : null;
}
