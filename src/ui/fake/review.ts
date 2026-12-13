// Fake Review inbox for the preview: two notes of the Informatik LK with proposals as the extraction makes them.
import type { MistakeProposalVM, ReviewNoteVM, ReviewService, ReviewStatVM, ReviewVM } from "../vm/review";

export const fakeMistakes: MistakeProposalVM[] = [
  { key: "mathe-lk|Vorzeichen", subjectName: "Mathe LK", category: "Vorzeichen", text: "Kann beim Umformen und beim Auflösen von Klammern die Vorzeichen sicher beachten", count: 2 },
];

export const fakeReviewNotes: ReviewNoteVM[] = [
  {
    file: "Fächer/👨‍💻 Informatik Systeme LK/2️⃣ Software-Engineering/Vorgehensmodelle.md",
    title: "Vorgehensmodelle",
    subjectName: "Informatik Systeme LK",
    areaName: "Software-Engineering",
    cardLinks: 2,
    blocks: [
      {
        hash: "f1a",
        kind: "paragraph",
        headingPath: ["Spiralmodell"],
        text: "Das Spiralmodell durchläuft vier Quadranten immer wieder: Ziele festlegen, Risiken analysieren und reduzieren, entwickeln und testen, nächsten Zyklus planen. Mit jeder Runde wächst das Produkt.",
        stats: [
          { text: "Kann die vier Quadranten des Spiralmodells nennen und erklären", kind: "ablauf", tier: "core" },
          { text: "Weiß, dass das Spiralmodell risikogetrieben ist", kind: "fakt", tier: "detail" },
        ],
      },
      {
        hash: "f2b",
        kind: "listItem",
        headingPath: ["Agile Methoden", "Scrum"],
        text: "Scrum: Sprints von 1–4 Wochen, Product Backlog (Product Owner), Sprint Backlog (Team), Daily Scrum, Review und Retrospektive am Ende jedes Sprints.",
        stats: [
          { text: "Kann den Ablauf eines Scrum-Sprints mit allen Meetings beschreiben", kind: "ablauf", tier: "core" },
          { text: "Kann die Rollen Product Owner, Scrum Master und Team unterscheiden", kind: "begriff", tier: "core" },
        ],
      },
      {
        hash: "f3c",
        kind: "table",
        headingPath: ["Vergleich"],
        text: "| Modell | Flexibilität | Dokumentation |\n| Wasserfall | gering | hoch |\n| Scrum | hoch | gering |",
        stats: [{ text: "Kann Wasserfallmodell und Scrum nach Flexibilität und Dokumentation vergleichen", kind: "zusammenhang", tier: "core" }],
      },
    ],
  },
  {
    file: "Fächer/👨‍💻 Informatik Systeme LK/Klasse 11 - alt/3️⃣ RAID + Backup/RAID.md",
    title: "RAID",
    subjectName: "Informatik Systeme LK",
    areaName: "Klasse 11 - alt",
    cardLinks: 0,
    blocks: [
      {
        hash: "r1",
        kind: "paragraph",
        headingPath: ["RAID 1"],
        text: "RAID 1 spiegelt alle Daten auf zwei Platten. Fällt eine aus, läuft das System mit der anderen weiter; nutzbar ist nur die Hälfte der Kapazität.",
        stats: [{ text: "Kann erklären, wie RAID 1 Ausfallsicherheit durch Spiegelung erreicht", kind: "zusammenhang", tier: "core" }],
      },
      {
        hash: "r2",
        kind: "callout",
        headingPath: ["RAID 5"],
        text: "RAID 5 verteilt Paritätsinformationen über mindestens drei Platten. Eine Platte darf ausfallen.",
        stats: [
          { text: "Weiß, dass RAID 5 mindestens drei Platten braucht und eine ausfallen darf", kind: "fakt", tier: "detail" },
          { text: "Kann das Prinzip der Parität bei RAID 5 erklären", kind: "zusammenhang", tier: "core" },
        ],
      },
    ],
  },
  {
    file: "Fächer/🧬 Biologie/1. Ökologie/Räuber-Beute.md",
    title: "Räuber-Beute",
    subjectName: "Biologie",
    areaName: "Ökologie",
    cardLinks: 1,
    blocks: [
      {
        hash: "b1",
        kind: "paragraph",
        headingPath: ["Lotka-Volterra-Regeln"],
        text: "1. Regel: Die Populationsgrößen von Räuber und Beute schwanken periodisch, die Maxima des Räubers folgen phasenverzögert denen der Beute.",
        stats: [{ text: "Kann die erste Lotka-Volterra-Regel erklären", kind: "zusammenhang", tier: "core" }],
      },
    ],
  },
];

export function createFakeReview(state: { isMain: boolean }): ReviewService {
  let notes = structuredClone(fakeReviewNotes);
  let mistakes = structuredClone(fakeMistakes);
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((fn) => fn());
  const drop = (file: string, hashes?: string[]) => {
    notes = notes
      .map((n) => (n.file !== file ? n : { ...n, blocks: n.blocks.filter((b) => hashes && !hashes.includes(b.hash)) }))
      .filter((n) => n.blocks.length);
  };
  const guard = () => {
    if (!state.isMain) throw new Error("Not the main device");
  };
  return {
    async load(): Promise<ReviewVM> {
      return {
        canWrite: state.isMain,
        readOnlyReason: state.isMain ? null : "Only the main device writes IDs into your notes. Turn on “Main device” in Settings › Device & data.",
        notes: structuredClone(notes),
        mistakes: structuredClone(mistakes),
      };
    },
    async count() {
      return notes.reduce((n, x) => n + x.blocks.length, 0) + mistakes.length;
    },
    async save(file, hash, stats: ReviewStatVM[]) {
      guard();
      const b = notes.find((n) => n.file === file)?.blocks.find((x) => x.hash === hash);
      if (b) b.stats = structuredClone(stats);
    },
    async accept(file, hashes) {
      guard();
      const note = notes.find((n) => n.file === file);
      const created = (note?.blocks ?? []).filter((b) => !hashes || hashes.includes(b.hash)).reduce((n, b) => n + b.stats.length, 0);
      drop(file, hashes);
      changed();
      return { created, stale: 0 };
    },
    async reject(file, hashes) {
      guard();
      drop(file, hashes);
      changed();
    },
    async acceptMistake(key) {
      guard();
      const m = mistakes.find((x) => x.key === key);
      mistakes = mistakes.filter((x) => x.key !== key);
      changed();
      return m ? `Skill added to ${m.subjectName}: “${m.text}”.` : "Already handled.";
    },
    async declineMistake(key) {
      guard();
      mistakes = mistakes.filter((x) => x.key !== key);
      changed();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
