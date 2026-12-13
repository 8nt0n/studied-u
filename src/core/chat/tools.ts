/**
 * The agent's tools (plan §9.6). Schemas, argument handling and result shaping are pure; everything that touches the
 * vault or the planner sits behind ChatHost (src/obsidian/chat-host.ts, a fake one in tests and scripts/chat-eval).
 * Results stay small: they are paid for on every later round of the turn.
 */

import { descriptionOf } from "../events/notes";
import type { ToolSpec } from "../ai/types";
import { addDays, calendarDay } from "../clock";
import { eventsBetween, isIsoDate, type EventRecord, type NewEventInput } from "../events/notes";
import { dayLabel, dayName } from "../prompts/chat";
import type { OverviewSubject } from "../stats/overview";
import type { ChatCard, ChatSource } from "./model";
import { findSubject, noteExcerpt, resolveNotePath, searchNotes, standingSummary, statsByIds, statsForTopic, type SearchDoc } from "./search";
import { noteTitle } from "./text";

export interface OverviewData {
  todos: { label: string; date: string; items: { title: string; minutes: number; done: boolean; kind: string }[] }[];
  streak: number;
  upcoming: { title: string; date: string; daysLeft: number }[];
}

export interface EventPatch {
  title?: string;
  date?: string;
  description?: string;
  subject?: string;
}

export type EventWrite = { ok: true; event: EventRecord } | { ok: false; errors: string[] };

export interface TestPrepInfo {
  title: string;
  minutesNeeded: number;
  windowDays: number;
  daysLeft: number;
  todayMinutes: number;
  /** Stats in the exam's scope. */
  scope: number;
}

export interface ChatHost {
  now(): Date;
  /** Study day (04:00 rule). */
  today(): Promise<string>;
  overview(): Promise<OverviewData>;
  subjects(): Promise<OverviewSubject[]>;
  noteDocs(): Iterable<SearchDoc>;
  /** Null when the path is not a scanned study note. */
  readNote(path: string): Promise<string | null>;
  listEvents(): Promise<EventRecord[]>;
  createEvent(input: NewEventInput): Promise<EventWrite>;
  updateEvent(id: string, patch: EventPatch): Promise<EventWrite>;
  createFocus(req: { statIds: string[]; label: string; when: string; repeatDays: number }): Promise<{ sessionId: string; day: string; days: number; stats: number; runId?: string }>;
  testPrep(eventId: string): Promise<TestPrepInfo | null>;
}

/** An event moved or got a new title, and with it a new id. */
export interface EventRename {
  from: string;
  to: string;
  title: string;
  label: string;
  day: string;
}

export interface ToolOutcome {
  /** JSON for the model. */
  result: unknown;
  card?: ChatCard;
  renamed?: EventRename;
  sources?: ChatSource[];
  /** Go there once the answer is saved. */
  navigate?: { route: string; params?: Record<string, string> };
}

export interface ChatTool {
  spec: ToolSpec;
  /** Same arguments twice in one turn are not run twice (a fallback mid-turn must not create a second event). */
  write?: boolean;
  run(args: Record<string, unknown>): Promise<ToolOutcome>;
}

type Props = Record<string, object>;
const obj = (properties: Props, required: string[] = []): object => ({ type: "object", properties, required, additionalProperties: false });
const str = (description: string): object => ({ type: "string", description });
const int = (description: string, minimum: number, maximum: number): object => ({ type: "integer", description, minimum, maximum });
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const fail = (error: string): ToolOutcome => ({ result: { error } });

export const CHAT_VIEWS = ["home", "calendar", "stats", "trophies", "settings", "review"] as const;

const eventRow = (e: EventRecord) => ({ id: e.id, title: e.title, date: e.date, weekday: dayName(e.date), type: e.type, ...(e.subject ? { subject: e.subject } : {}), ...(e.grade !== null && e.grade !== undefined ? { grade: e.grade } : {}) });

const eventCard = (e: EventRecord, verb: "created" | "updated" | "opened"): ChatCard => ({ kind: "event", verb, eventId: e.id, title: e.title, label: dayLabel(e.date), day: e.date });

function dateProblem(date: string, h: ChatHost): string | null {
  if (!isIsoDate(date)) return `"${date}" is not a date; use YYYY-MM-DD.`;
  if (date < calendarDay(h.now())) return `${date} is in the past; ask the user which date they mean.`;
  return null;
}

async function findEvent(h: ChatHost, id: string): Promise<EventRecord | null> {
  const all = await h.listEvents();
  return all.find((e) => e.id === id) ?? all.find((e) => e.title.toLowerCase() === id.toLowerCase()) ?? null;
}

function subjectId(name: string, subjects: readonly OverviewSubject[]): string {
  return findSubject(name, subjects)?.id ?? name;
}

/** The model never sees the old description, so new text is added; a text that already contains the old one replaces it. */
export function mergeDescription(old: string | undefined, next: string): string {
  const before = (old ?? "").trim();
  const added = next.trim();
  if (!before || added.includes(before)) return added;
  if (before.includes(added)) return before;
  return `${before}\n\n${added}`;
}

export function createChatTools(h: ChatHost): ChatTool[] {
  return [
    {
      spec: { name: "get_overview", description: "Today's and tomorrow's TO-DOs, the streak and upcoming exams.", parameters: obj({}) },
      run: async () => ({ result: await h.overview() }),
    },
    {
      spec: {
        name: "get_standing",
        description: "Mastery per subject; with a subject its topics and weakest stats; with a topic that topic. Stat ids are for create_focus.",
        parameters: obj({ subject: str("Subject name, optional"), topic: str("Topic name, optional") }),
      },
      run: async (a) => ({ result: standingSummary(await h.subjects(), text(a.subject) || null, text(a.topic) || null) }),
    },
    {
      spec: { name: "search_notes", description: "Finds the user's notes by words. Returns paths, headings and snippets.", parameters: obj({ query: str("Search words") }, ["query"]) },
      run: async (a) => {
        const hits = searchNotes(text(a.query), h.noteDocs());
        return { result: hits.length ? { hits } : { hits: [], note: "Nothing found. Try other words once, then say the notes do not cover it." } };
      },
    },
    {
      spec: {
        name: "read_note",
        description: "Reads a note, or one section of it. Long notes are cut; use heading for the rest.",
        parameters: obj({ path: str("Exact path from search_notes"), heading: str("Section heading, optional") }, ["path"]),
      },
      run: async (a) => {
        const known = [...h.noteDocs()].map((d) => d.path);
        const path = resolveNotePath(text(a.path), known);
        const raw = path ? await h.readNote(path) : null;
        if (!path || raw === null) return fail(`No study note at "${text(a.path)}". Use search_notes.`);
        const x = noteExcerpt(raw, text(a.heading) || null);
        return {
          result: { path, text: x.text, ...(x.truncated ? { truncated: true, headings: x.headings } : {}), ...(x.headingFound ? {} : { note: "Heading not found, showing the whole note.", headings: x.headings }) },
          sources: [{ path, title: noteTitle(path) }],
        };
      },
    },
    {
      spec: {
        name: "list_events",
        description: "Events and exams in the calendar, by date. Default: from today on.",
        parameters: obj({ from: str("YYYY-MM-DD, optional"), to: str("YYYY-MM-DD, optional") }),
      },
      run: async (a) => {
        const today = calendarDay(h.now());
        const from = text(a.from) || today;
        const to = text(a.to) || addDays(today, 366);
        for (const d of [from, to]) if (!isIsoDate(d)) return fail(`"${d}" is not a date; use YYYY-MM-DD.`);
        const list = eventsBetween(await h.listEvents(), from, to);
        return { result: { events: list.slice(0, 15).map(eventRow), ...(list.length > 15 ? { more: list.length - 15 } : {}) } };
      },
    },
    {
      write: true,
      spec: {
        name: "create_event",
        description: "Adds an event or exam to the calendar.",
        parameters: obj(
          {
            title: str('e.g. "Chemie Test"'),
            date: str("YYYY-MM-DD"),
            type: { type: "string", enum: ["exam", "event"], description: "exam = Test, Klausur, Klassenarbeit" },
            subject: str("Subject name, needed for an exam"),
            description: str("What it covers, optional"),
          },
          ["title", "date", "type"],
        ),
      },
      run: async (a) => {
        const date = text(a.date);
        const problem = dateProblem(date, h);
        if (problem) return fail(problem);
        const type = a.type === "exam" ? "exam" : "event";
        const title = text(a.title);
        const subjects = await h.subjects();
        const name = text(a.subject) || (type === "exam" ? title.replace(/\b(test|klausur|klassenarbeit|lk|kurs)\b/gi, "").trim() : "");
        const description = text(a.description);
        const r = await h.createEvent({ title, date, type, ...(name ? { subject: subjectId(name, subjects) } : {}), ...(description ? { description } : {}) });
        if (!r.ok) return fail(r.errors.join(" "));
        return { result: { ok: true, event: eventRow(r.event) }, card: eventCard(r.event, "created") };
      },
    },
    {
      write: true,
      spec: {
        name: "update_event",
        description: "Changes an event: new title, date, subject or description. Grades and scope stay. The id may change.",
        parameters: obj({ id: str("Event id from list_events"), title: str("optional"), date: str("YYYY-MM-DD, optional"), subject: str("optional"), description: str("optional") }, ["id"]),
      },
      run: async (a) => {
        const e = await findEvent(h, text(a.id));
        if (!e) return fail(`No event "${text(a.id)}". Use list_events.`);
        const date = text(a.date);
        const problem = date ? dateProblem(date, h) : null;
        if (problem) return fail(problem);
        const patch: EventPatch = {};
        if (text(a.title)) patch.title = text(a.title);
        if (date) patch.date = date;
        if (text(a.subject)) patch.subject = subjectId(text(a.subject), await h.subjects());
        if (typeof a.description === "string") patch.description = mergeDescription(descriptionOf(e.body), a.description);
        if (!Object.keys(patch).length) return fail("Nothing to change.");
        const from = e.id;
        const r = await h.updateEvent(from, patch);
        if (!r.ok) return fail(r.errors.join(" "));
        return {
          result: { ok: true, event: eventRow(r.event) },
          card: eventCard(r.event, "updated"),
          ...(r.event.id !== from ? { renamed: { from, to: r.event.id, title: r.event.title, label: dayLabel(r.event.date), day: r.event.date } } : {}),
        };
      },
    },
    {
      // Never deletes: it only puts a confirm card under the answer. The card's button does the deleting.
      // `write` = one card, also when the model asks twice.
      write: true,
      spec: { name: "delete_event", description: "Asks the user to confirm deleting an event, with a card in the chat. Does not delete anything by itself.", parameters: obj({ id: str("Event id from list_events") }, ["id"]) },
      run: async (a) => {
        const e = await findEvent(h, text(a.id));
        if (!e) return fail(`No event "${text(a.id)}". Use list_events.`);
        return {
          result: { status: "awaiting_user_confirmation", event: eventRow(e), note: "Not deleted. The user must tap Delete on the card." },
          card: { kind: "delete", eventId: e.id, title: e.title, label: dayLabel(e.date), state: "pending" },
        };
      },
    },
    {
      spec: { name: "open_event", description: "Jumps to the calendar with this event open.", parameters: obj({ id: str("Event id from list_events") }, ["id"]) },
      run: async (a) => {
        const e = await findEvent(h, text(a.id));
        if (!e) return fail(`No event "${text(a.id)}". Use list_events.`);
        return { result: { ok: true }, card: eventCard(e, "opened"), navigate: { route: "calendar", params: { event: e.id, day: e.date } } };
      },
    },
    {
      write: true,
      spec: {
        name: "create_focus",
        description: "Creates a Focus session on a topic or on stats; it appears in the TO-DOs. Give a topic, or stat_ids from get_standing.",
        parameters: obj({
          topic: str("Topic name"),
          subject: str("Subject name, optional"),
          stat_ids: { type: "array", items: { type: "string" }, description: "Stat ids, instead of a topic" },
          minutes: int("Wanted length; a Focus is at most 20", 2, 20),
          date: str('YYYY-MM-DD, default today'),
          repeat_days: int("Repeat on this many days, default 1", 1, 14),
        }),
      },
      run: async (a) => {
        const subjects = await h.subjects();
        const ids = Array.isArray(a.stat_ids) ? a.stat_ids.filter((x): x is string => typeof x === "string") : [];
        const topic = text(a.topic);
        let stats = ids.length ? statsByIds(ids, subjects) : statsForTopic(topic, subjects, text(a.subject) || null);
        if (!stats.length) return fail(`No stats found for "${topic || ids.join(", ")}". Use get_standing to see the topics.`);
        // Weakest first, about 1.5 minutes per stat.
        if (typeof a.minutes === "number") stats = stats.slice(0, Math.max(1, Math.round(a.minutes / 1.5)));
        const today = await h.today();
        const date = text(a.date) || today;
        if (!isIsoDate(date)) return fail(`"${date}" is not a date; use YYYY-MM-DD.`);
        if (date < today) return fail(`${date} is in the past.`);
        const label = topic || stats[0]!.text.slice(0, 40);
        const days = typeof a.repeat_days === "number" ? a.repeat_days : 1;
        const s = await h.createFocus({ statIds: stats.map((x) => x.id), label, when: date, repeatDays: days });
        const when = `${dayLabel(s.day)}${s.days > 1 ? ` + ${s.days - 1} more day${s.days === 2 ? "" : "s"}` : ""}`;
        return {
          result: { ok: true, label, stats: s.stats, first_day: s.day, days: s.days },
          card: { kind: "focus", title: label, label: `${when}, ${s.stats} stat${s.stats === 1 ? "" : "s"}`, sessionId: s.sessionId, ...(s.runId ? { runId: s.runId } : {}) },
        };
      },
    },
    {
      spec: {
        name: "replan_testprep",
        description: "Recomputes the Test-Prep of an exam from today's mastery and reports the plan. Test-Prep is always planned fresh, so this also shows the current plan.",
        parameters: obj({ exam: str("Event id from list_events") }, ["exam"]),
      },
      run: async (a) => {
        const e = await findEvent(h, text(a.exam));
        if (!e) return fail(`No event "${text(a.exam)}". Use list_events.`);
        if (e.type !== "exam") return fail(`"${e.title}" is not an exam.`);
        const p = await h.testPrep(e.id);
        if (!p) return fail(`"${e.title}" has no scope yet or is already over. The user can set the scope on the calendar page.`);
        const label = p.todayMinutes > 0 ? `${p.todayMinutes} min today, ${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"} left` : `Starts ${p.windowDays} day${p.windowDays === 1 ? "" : "s"} before the exam`;
        return {
          result: { title: p.title, minutes_needed: p.minutesNeeded, window_days: p.windowDays, days_left: p.daysLeft, minutes_today: p.todayMinutes, stats_in_scope: p.scope },
          card: { kind: "testprep", title: p.title, label, eventId: e.id, day: e.date },
        };
      },
    },
    {
      spec: { name: "open_view", description: "Opens a page of the app.", parameters: obj({ name: { type: "string", enum: [...CHAT_VIEWS] } }, ["name"]) },
      run: async (a) => {
        const name = text(a.name);
        if (!(CHAT_VIEWS as readonly string[]).includes(name)) return fail(`Unknown page "${name}".`);
        const title = name[0]!.toUpperCase() + name.slice(1);
        return { result: { ok: true }, card: { kind: "view", title, route: name }, navigate: { route: name } };
      },
    },
  ];
}
