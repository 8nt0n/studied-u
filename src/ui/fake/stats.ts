// Fake Stats page data: a few subjects with topic paths like Calendar-2's Standing ("Agile Methoden › Scrum").
import type { AtomicStat } from "../../core/model/stat";
import { buildOverview, type OverviewSubjectInput } from "../../core/stats/overview";
import type { TopicAssignment } from "../../core/stats/topics";
import type { StatsService, StatsVM } from "../vm/stats";

const SUBJECTS: OverviewSubjectInput[] = [
  { id: "informatik-systeme-lk", name: "Informatik Systeme LK", emoji: "👨‍💻", areas: [{ id: "prozessmodellierung", name: "Prozessmodellierung" }, { id: "software-engineering", name: "Software-Engineering" }, { id: "klasse-11-alt", name: "Klasse 11 - alt" }] },
  { id: "mathe-lk", name: "Mathe LK", emoji: "🧮", areas: [{ id: "1-grundlagen-der-differentialrechnung", name: "1 - Grundlagen der Differentialrechnung" }] },
  { id: "biologie", name: "Biologie", emoji: "🧬", areas: [{ id: "1-oekologie", name: "1. Ökologie" }] },
  { id: "geschichte", name: "Geschichte", emoji: "🏛️", areas: [{ id: "lb1-politik-gestalten", name: "LB1 - Politik Gestalten" }] },
  { id: "deutsch", name: "Deutsch", emoji: "🇩🇪", areas: [] },
];

// [subject, area, topic path, text, tier, mastery (null = new), due]
type Row = [string, string, string, string, "core" | "detail", number | null, boolean?];
const ROWS: Row[] = [
  ["informatik-systeme-lk", "software-engineering", "Vorgehensmodelle › Spiralmodell", "Kann die vier Quadranten des Spiralmodells nennen und erklären", "core", 0.72],
  ["informatik-systeme-lk", "software-engineering", "Vorgehensmodelle › Spiralmodell", "Weiß, dass das Spiralmodell risikogetrieben ist", "detail", 0.4, true],
  ["informatik-systeme-lk", "software-engineering", "Vorgehensmodelle › Wasserfallmodell", "Kann die Phasen des Wasserfallmodells in der richtigen Reihenfolge nennen", "core", 0.85],
  ["informatik-systeme-lk", "software-engineering", "Vorgehensmodelle › Wasserfallmodell", "Kann Vor- und Nachteile des Wasserfallmodells abwägen", "core", 0.31, true],
  ["informatik-systeme-lk", "software-engineering", "Agile Methoden › Scrum", "Kann den Ablauf eines Scrum-Sprints beschreiben", "core", 0.55],
  ["informatik-systeme-lk", "software-engineering", "Agile Methoden › Scrum", "Kann die Scrum-Rollen unterscheiden", "core", 0.18, true],
  ["informatik-systeme-lk", "software-engineering", "Agile Methoden › Kanban", "Kann das Kanban-Board und WIP-Limits erklären", "detail", null],
  ["informatik-systeme-lk", "software-engineering", "UML › Klassendiagramm", "Kann Assoziation, Aggregation und Komposition unterscheiden", "core", 0.62],
  ["informatik-systeme-lk", "software-engineering", "UML › Klassendiagramm", "Kann Multiplizitäten an Assoziationen lesen", "detail", 0.9],
  ["informatik-systeme-lk", "software-engineering", "UML › Anwendungsfalldiagramm", "Kann include- und extend-Beziehungen unterscheiden", "core", null],
  ["informatik-systeme-lk", "prozessmodellierung", "BPMN › Gateways", "Kann XOR-, AND- und OR-Gateways unterscheiden", "core", 0.8],
  ["informatik-systeme-lk", "prozessmodellierung", "BPMN › Ereignisse", "Kann Start-, Zwischen- und Endereignisse zuordnen", "core", 0.66, true],
  ["informatik-systeme-lk", "prozessmodellierung", "BPMN › Pools und Lanes", "Weiß, wofür Pools und Lanes stehen", "detail", 0.95],
  ["informatik-systeme-lk", "klasse-11-alt", "RAID", "Kann erklären, wie RAID 1 Ausfallsicherheit durch Spiegelung erreicht", "core", 0.45],
  ["informatik-systeme-lk", "klasse-11-alt", "RAID", "Kann das Prinzip der Parität bei RAID 5 erklären", "core", 0.2, true],
  ["informatik-systeme-lk", "klasse-11-alt", "Backup-Strategien", "Kann Voll-, differentielles und inkrementelles Backup vergleichen", "core", 0.5],
  ["mathe-lk", "1-grundlagen-der-differentialrechnung", "Ableitung › Definition", "Kann die Ableitung als Grenzwert des Differenzenquotienten definieren", "core", 0.58, true],
  ["mathe-lk", "1-grundlagen-der-differentialrechnung", "Ableitung › Regeln", "Kann Produkt- und Kettenregel anwenden", "core", 0.35],
  ["mathe-lk", "1-grundlagen-der-differentialrechnung", "Änderungsraten", "Kann mittlere und momentane Änderungsrate unterscheiden", "core", 0.77],
  ["biologie", "1-oekologie", "Populationsökologie › Räuber-Beute", "Kann die Lotka-Volterra-Regeln erklären", "core", 0.64],
  ["biologie", "1-oekologie", "Populationsökologie › Wachstum", "Kann exponentielles und logistisches Wachstum vergleichen", "core", 0.12, true],
  ["biologie", "1-oekologie", "Ökosystem", "Kann biotische und abiotische Faktoren unterscheiden", "detail", 0.88],
  ["geschichte", "lb1-politik-gestalten", "Weimarer Republik", "Kann die Belastungen der Weimarer Republik erläutern", "core", null],
];

function fakeOverview(): StatsVM["subjects"] {
  const stats: AtomicStat[] = [];
  const assignments: Record<string, TopicAssignment> = {};
  const mastery = new Map<string, { mastery: number; due: boolean }>();
  ROWS.forEach(([subject, area, path, text, tier, m, due], i) => {
    const id = `f${i.toString(36).padStart(5, "0")}`;
    stats.push({ id, anchor: `su-${id}`, file: `Fächer/${subject}/${path.split(" › ")[0]}.md`, text, kind: "begriff", tier, sourceHash: "x", status: "active", created: "2026-10-20T10:00:00.000Z", subject, area });
    assignments[id] = { subject, area, path: path.split(" › ") };
    if (m !== null) mastery.set(id, { mastery: m, due: due ?? false });
  });
  return buildOverview({ subjects: SUBJECTS, stats, assignments, mastery: { get: (id) => mastery.get(id) ?? null } });
}

export function createFakeStats(reviewCount: () => Promise<number>): StatsService {
  return {
    async load() {
      return { subjects: fakeOverview(), reviewCount: await reviewCount(), masterySource: "Mastery from the imported Spaced Repetition history (FSRS comes in Phase 2)." };
    },
    openStat(stat) {
      console.debug(`[studied-u preview] open ${stat.file}#^${stat.anchor}`);
    },
    async focus(_id, opts = {}) {
      const days = opts.repeatDays ?? 1;
      return { message: `Focus planned ${opts.when === "tomorrow" ? "for tomorrow" : "for today"}${days > 1 ? ` (${days} days)` : ""}.` };
    },
  };
}
