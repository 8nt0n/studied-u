/** In-memory ChatHost for tests and scripts/chat-eval: note blocks, a small stats tree, events, a Focus list. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { addDays } from "../../src/core/clock";
import type { ChatHost, EventPatch, EventWrite, TestPrepInfo } from "../../src/core/chat/tools";
import type { SearchDoc } from "../../src/core/chat/search";
import { renamedEvent, safeTitle, validateNewEvent, type EventRecord, type NewEventInput } from "../../src/core/events/notes";
import type { OverviewNode, OverviewStat, OverviewSubject } from "../../src/core/stats/overview";

export const EVAL_NOW = "2026-10-30T12:00:00Z"; // a Friday

const stat = (id: string, text: string, mastery: number): OverviewStat => ({ id, text, kind: "begriff", tier: "core", file: "x.md", anchor: `su-${id}`, status: "active", mastery, due: mastery < 0.5, isNew: mastery === 0 });

function topic(id: string, label: string, stats: OverviewStat[]): OverviewNode {
  const mastery = stats.reduce((a, s) => a + s.mastery, 0) / stats.length;
  return { id, label, level: "topic", stats, children: [], mastery, statCount: stats.length, due: stats.filter((s) => s.due).length };
}

export function fakeSubjects(): OverviewSubject[] {
  const raid = topic("informatik/_/RAID", "RAID", [stat("s1", "Kann RAID 5 als Kombination aus Striping und Parität erklären", 0.15), stat("s2", "Weiß, dass RAID 1 Viren und Fehlbedienungen mitspiegelt", 0.3)]);
  const model = topic("informatik/_/Vorgehensmodelle", "Vorgehensmodelle", [stat("s3", "Kann die Vor- und Nachteile des Wasserfallmodells nennen", 0.8), stat("s4", "Kann die Rolle des Risikomanagements im Spiralmodell erklären", 0.45)]);
  const food = topic("biologie/_/Nahrungsbeziehungen", "Nahrungsbeziehungen", [stat("s5", "Kann die Stufen einer Nahrungskette nennen", 0.7)]);
  const area = (id: string, label: string, children: OverviewNode[]): OverviewNode => ({ id, label, level: "area", stats: [], children, mastery: children.reduce((a, c) => a + c.mastery, 0) / children.length, statCount: children.reduce((a, c) => a + c.statCount, 0), due: children.reduce((a, c) => a + c.due, 0) });
  const inf = area("informatik/_", "Ohne Lernbereich", [raid, model]);
  const bio = area("biologie/_", "Ohne Lernbereich", [food]);
  return [
    { id: "informatik-systeme-lk", name: "Informatik Systeme LK", areas: [inf], mastery: inf.mastery, statCount: inf.statCount, due: inf.due },
    { id: "biologie", name: "Biologie", areas: [bio], mastery: bio.mastery, statCount: bio.statCount, due: bio.due },
  ];
}

export const SENSITIVE_NOTE = "Fächer/Geschichte/Kalter Krieg in Ostasien.md";
const SENSITIVE_TEXT = "# Kalter Krieg in Ostasien\n\nNach 1949 zog sich die Regierung nach Taiwan zurück. Die USA sicherten die Insel im Kalten Krieg ab.\n\n## Koreakrieg\n\nDer Koreakrieg begann 1950.\n";

export interface FakeHostOptions {
  /** Notes as vault path → text. */
  notes?: Record<string, string>;
  fixturesDir?: string;
  events?: EventRecord[];
}

/** Notes from the saved extract inputs (no dev vault needed) + one note with a trigger word. */
export function fixtureNotes(dir: string): Record<string, string> {
  const notes: Record<string, string> = { [SENSITIVE_NOTE]: SENSITIVE_TEXT };
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
    const { input } = JSON.parse(readFileSync(join(dir, f), "utf8")) as { input: { file: string; blocks: { text: string; headingPath: string[] }[] } };
    let last = "";
    const lines: string[] = [];
    for (const b of input.blocks) {
      const h = b.headingPath.join(" › ");
      if (h && h !== last) lines.push(`## ${h}`);
      last = h;
      lines.push(b.text, "");
    }
    notes[input.file] = lines.join("\n");
  }
  return notes;
}

function toDocs(notes: Record<string, string>): SearchDoc[] {
  return Object.entries(notes).map(([path, text]) => {
    let heading: string[] = [];
    const blocks: { text: string; headingPath: string[] }[] = [];
    for (const para of text.split(/\n\s*\n/)) {
      const m = /^#+\s+(.*)$/m.exec(para);
      if (m) heading = [m[1]!];
      const rest = para.replace(/^#+\s+.*$/gm, "").trim();
      if (rest) blocks.push({ text: rest, headingPath: heading });
    }
    return { path, blocks };
  });
}

export function fakeChatHost(o: FakeHostOptions = {}, at = EVAL_NOW) {
  const events: EventRecord[] = o.events ?? [
    { id: "2026-11-02 Informatik Systeme Test", title: "Informatik Systeme Test", date: "2026-11-02", type: "exam", subject: "informatik-systeme-lk", grade: null, scope: ["s1", "s2"], path: "Studied.u/Events/2026-11-02 Informatik Systeme Test.md", body: "" } as EventRecord,
  ];
  const notes = o.notes ?? {};
  const docs = toDocs(notes);
  const focus: { statIds: string[]; label: string; when: string; repeatDays: number }[] = [];
  const log = { reads: [] as string[], deleted: [] as string[] };
  const today = at.slice(0, 10);
  const write = (e: EventRecord): EventWrite => ({ ok: true, event: e });
  const host: ChatHost = {
    now: () => new Date(at),
    today: async () => today,
    overview: async () => ({
      todos: [{ label: "Today", date: today, items: [{ title: "Daily", minutes: 15, done: false, kind: "daily" }] }, { label: "Tomorrow", date: addDays(today, 1), items: [] }],
      streak: 4,
      upcoming: [{ title: "Informatik Systeme Test", date: "2026-11-02", daysLeft: 3 }],
    }),
    subjects: async () => fakeSubjects(),
    noteDocs: () => docs,
    async readNote(path) {
      log.reads.push(path);
      return notes[path] ?? null;
    },
    listEvents: async () => [...events],
    async createEvent(input: NewEventInput) {
      const ids = new Set(events.map((e) => e.id));
      const errors = validateNewEvent(input, ids);
      if (errors.length) return { ok: false, errors };
      const title = safeTitle(input.title);
      const e = { id: `${input.date} ${title}`, title, date: input.date, type: input.type, subject: input.subject, grade: null, scope: [], path: `Studied.u/Events/${input.date} ${title}.md`, body: input.description ?? "" } as EventRecord;
      events.push(e);
      return write(e);
    },
    async updateEvent(id: string, patch: EventPatch) {
      const e = events.find((x) => x.id === id);
      if (!e) return { ok: false, errors: ["gone"] };
      const next = renamedEvent(e, patch, new Set(events.map((x) => x.id)));
      if (next.errors.length) return { ok: false, errors: next.errors };
      Object.assign(e, patch, { id: next.id });
      return write(e);
    },
    async createFocus(req) {
      focus.push(req);
      return { sessionId: `focus-${focus.length}`, day: req.when, days: req.repeatDays, stats: req.statIds.length, ...(req.when === today ? { runId: `focus-${focus.length}--${today}` } : {}) };
    },
    testPrep: async (): Promise<TestPrepInfo | null> => ({ title: "Test Prep - Informatik", minutesNeeded: 12, windowDays: 2, daysLeft: 3, todayMinutes: 0, scope: 2 }),
  };
  return { host, events, focus, log };
}
