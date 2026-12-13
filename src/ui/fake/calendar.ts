// Fake data for the Calendar screen, reproducing Calendar.png / Calendar-2.png.
// Standing bar lengths are measured from Calendar-2.png (each bar is 100 px wide at 100 %).
// Every top-level topic has children (the mockup draws a triangle in front of each of them);
// only "Agile Methoden" (Scrum, XP) is expanded, as in the mockup.
import { applyGrade, germanDate, squareByDate, weekdayOf } from "../calendar/model";
import type { CalendarEventVM, CalendarService, CalendarVM, ExamAnalysisVM, ScopeOptionVM, StandingNodeVM } from "../vm/calendar";
import type { MonthVM } from "../vm/common";
import { fakeNovember, fakeOctober, fakeSeptember } from "./common";

function node(id: string, label: string, mastery: number, children: StandingNodeVM[] = [], expanded = false): StandingNodeVM {
  return { id, label, mastery, expanded, children };
}

const LABELS = { descriptionLabel: "User-Description", standingLabel: "Standing", standingNote: "(aus Stats übernommen)" };

/** Copy of a shared month with extra event ids on some days (the shared month stays untouched). */
function withExtraEvents(month: MonthVM, extra: Record<number, string[]>): MonthVM {
  return {
    ...month,
    rows: month.rows.map((row) =>
      row.map((square) => ({ ...square, eventIds: [...square.eventIds, ...(extra[square.day] ?? [])] })),
    ),
  };
}

const informatik: CalendarEventVM = {
  id: "exam-informatik-systeme",
  kind: "exam",
  title: "Informatik Systeme Test",
  subject: "Informatik Systeme",
  date: "2026-10-26",
  weekday: "Monday",
  dateLabel: "26.10.2026",
  ...LABELS,
  description:
    "Es kommt alles zum Kapitel “Software-Engineering” dran, also z.B. Spiralmodell, V-Modell, Wasserfallmodell und so",
  standing: [
    node("v-modell", "V-Modell", 0.28, [
      node("v-modell-phasen", "Phasen", 0.34),
      node("v-modell-testebenen", "Testebenen", 0.22),
    ]),
    node("spiralmodell", "Spiralmodell", 0.36, [
      node("spiralmodell-risikoanalyse", "Risikoanalyse", 0.41),
      node("spiralmodell-quadranten", "Quadranten", 0.31),
    ]),
    node("wasserfallmodell", "Wasserfallmodell", 0.81, [
      node("wasserfallmodell-phasen", "Phasen", 0.86),
      node("wasserfallmodell-bewertung", "Vor- und Nachteile", 0.76),
    ]),
    node("agile-methoden", "Agile Methoden", 0.5, [node("scrum", "Scrum", 0.5), node("xp", "XP", 0.06)], true),
    node("schichtenmodell", "Schichtenmodell", 0.81, [
      node("schichtenmodell-schichten", "Drei-Schichten-Architektur", 0.84),
      node("schichtenmodell-vorteile", "Vorteile", 0.78),
    ]),
    node("programmiersprachen", "Programmiersprachen", 0.81, [
      node("programmiersprachen-paradigmen", "Paradigmen", 0.79),
      node("programmiersprachen-uebersetzer", "Compiler und Interpreter", 0.83),
    ]),
    node("software-eigenschaften", "Software Eigenschaften", 0.81, [
      node("software-eigenschaften-qualitaet", "Qualitätsmerkmale", 0.81),
    ]),
  ],
  grade: null,
  attachments: [],
};

const mathe: CalendarEventVM = {
  id: "exam-mathe-klausur",
  kind: "exam",
  title: "Mathe LK Klausur",
  subject: "Mathe",
  date: "2026-10-02",
  weekday: "Friday",
  dateLabel: "02.10.2026",
  ...LABELS,
  description: "Gebrochenrationale Funktionen: Nullstellen, Definitionslücken, Asymptoten",
  standing: [
    node("nst-gebrochenrational", "NST. von Gebrochenrationale Fkt.", 0.62),
    node("def-luecken", "Def-Lücken Gebrochenrationale Fkt.", 0.48),
  ],
  grade: null,
  attachments: [],
};

const geschichte: CalendarEventVM = {
  id: "exam-geschichte-test",
  kind: "exam",
  title: "Geschichte Test",
  subject: "Geschichte",
  date: "2026-10-14",
  weekday: "Wednesday",
  dateLabel: "14.10.2026",
  ...LABELS,
  description: "Staatstheorien (Hobbes, Locke, Montesquieu) und Demokratieformen",
  standing: [
    node("staatstheorie-hobbes", "Staatstheorie Hobbes", 0.7),
    node("demokratieformen", "Demokratieformen", 0.55),
  ],
  grade: null,
  attachments: [],
};

/** Second event on 14.10. (not in the mockup): a day with two events opens the selector first. */
const chemie: CalendarEventVM = {
  id: "exam-chemie-test",
  kind: "exam",
  title: "Chemie Test",
  subject: "Chemie",
  date: "2026-10-14",
  weekday: "Wednesday",
  dateLabel: "14.10.2026",
  ...LABELS,
  description: "Über 1.3-2.1: Moleküle, Kohlenstoff, Bindungsarten",
  standing: [
    node("molekuele", "Moleküle", 0.66),
    node("kohlenstoff", "Kohlenstoff", 0.42),
    node("bindungsarten", "Bindungsarten", 0.58),
  ],
  grade: null,
  attachments: [],
};

export const FAKE_ANALYSIS: ExamAnalysisVM = {
  dateLabel: "30.10.2026",
  pages: 2,
  legibility: "partial",
  legibilityNote: "Punkte gut lesbar, Handschrift nur teilweise.",
  points: { got: 11, max: 20 },
  questions: [
    { label: "1a", got: 5, max: 5, summary: "Grenzwert für x gegen unendlich berechnen", comment: null, operator: "Berechne" },
    { label: "1b", got: 2, max: 6, summary: "Polstelle untersuchen", comment: "Vorzeichen!", operator: "Untersuche" },
    { label: "2", got: 4, max: 9, summary: "Asymptoten begründen", comment: "Begründung fehlt", operator: "Begründe" },
  ],
  weak: [{ text: "Kann das Verhalten an Polstellen untersuchen", score: 0.33 }],
  calibration: [{ text: "Kann das Verhalten an Polstellen untersuchen", mastery: 0.71, score: 0.33 }],
  skills: ["Kann beim Umformen Vorzeichen sicher behalten"],
  tasks: 2,
  warnings: [],
};

export const fakeCalendar: CalendarVM = {
  // The blue square in Calendar.png is the 24th (see the note in ./common.ts).
  today: "2026-10-24",
  title: "Calendar",
  months: [fakeSeptember, withExtraEvents(fakeOctober, { 14: [chemie.id] }), fakeNovember],
  legend: { lessLabel: "Less", moreLabel: "More", kinds: ["missed", "g1", "g2", "g3", "g4"] },
  events: [informatik, mathe, geschichte, chemie],
};

/** Scope editor rows from a Standing tree (fake: leaves stand in for stats). */
function optionsOf(nodes: StandingNodeVM[]): ScopeOptionVM[] {
  return nodes.map((n) => {
    const children = optionsOf(n.children);
    const statIds = children.length ? children.flatMap((c) => c.statIds) : [n.id];
    return { id: n.id, label: n.label, mastery: n.mastery, statIds, ...(children.length ? {} : { statId: n.id }), children };
  });
}

const leafIds = (nodes: StandingNodeVM[]): string[] => nodes.flatMap((n) => (n.children.length ? leafIds(n.children) : [n.id]));

/**
 * Stateful in-memory CalendarService for the preview: grades recolor squares, "+ Event" adds a square event,
 * uploads list the file names, the scope editor ticks the fake Standing leaves.
 */
export function createFakeCalendarService(): CalendarService {
  const vm: CalendarVM = structuredClone(fakeCalendar);
  const trees = new Map(vm.events.map((e) => [e.id, structuredClone(e.standing)]));
  for (const e of vm.events) e.scope = leafIds(e.standing);
  vm.subjects = [
    { id: "informatik-systeme-lk", name: "Informatik Systeme LK" },
    { id: "mathe-lk", name: "Mathe LK" },
    { id: "chemie", name: "Chemie" },
  ];
  vm.initialMonth = "2026-09";
  const info = vm.events.find((e) => e.id === "exam-informatik-systeme");
  if (info) info.readiness = 0.46;
  const find = (id: string) => vm.events.find((e) => e.id === id);
  return {
    load: async () => structuredClone(vm),
    async setGrade(id, points) {
      if (points === null) {
        const e = find(id);
        if (e) e.grade = null;
      } else applyGrade(vm, id, points);
    },
    async addEvent(input) {
      const errors: string[] = [];
      if (!input.title.trim()) errors.push("Enter a title.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) errors.push("Enter a valid date.");
      if (input.kind === "exam" && !input.subject) errors.push("Pick the exam's subject.");
      if (errors.length) return { ok: false, errors };
      const id = `${input.date} ${input.title.trim()}`;
      const square = squareByDate(vm.months, input.date);
      if (square) {
        square.eventIds.push(id);
        if (input.kind === "exam" && square.kind === "future") square.kind = "exam";
      }
      vm.events.push({
        id,
        kind: input.kind,
        title: input.title.trim(),
        subject: vm.subjects?.find((s) => s.id === input.subject)?.name ?? null,
        date: input.date,
        weekday: weekdayOf(input.date),
        dateLabel: germanDate(input.date),
        ...LABELS,
        description: input.description,
        standing: [],
        grade: null,
        attachments: [],
        scope: [],
        readiness: null,
      });
      return { ok: true, id };
    },
    async upload(id, files) {
      const e = find(id);
      const paths = files.map((f) => `Studied.u/Events/attachments/${id} - ${f.name}`);
      e?.attachments.push(...paths);
      return paths;
    },
    async analyze(id, onProgress) {
      onProgress("Reading the pages…");
      const e = find(id);
      if (e) e.analysis = FAKE_ANALYSIS;
      return { ok: true, message: "Analysis done." };
    },
    async scopeEditor(id) {
      const e = find(id);
      const nodes = optionsOf(trees.get(id) ?? []);
      return { nodes, scope: e?.scope ?? [], note: nodes.length ? null : "This subject has no stats yet." };
    },
    async setScope(id, statIds) {
      const e = find(id);
      if (!e) return;
      e.scope = [...statIds];
      const keep = new Set(statIds);
      const prune = (nodes: StandingNodeVM[]): StandingNodeVM[] =>
        nodes.flatMap((n) => {
          if (!n.children.length) return keep.has(n.id) ? [n] : [];
          const children = prune(n.children);
          return children.length ? [{ ...n, children }] : [];
        });
      e.standing = prune(structuredClone(trees.get(id) ?? []));
    },
  };
}
