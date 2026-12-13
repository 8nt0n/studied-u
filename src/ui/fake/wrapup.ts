// Fake Wrap-Up: a plausible week in memory; save only reports.
import type { WrapupService, WrapupVM } from "../vm/wrapup";

const VM: WrapupVM = {
  day: "2026-10-31",
  week: "2026-W44",
  rangeLabel: "25.10. – 31.10.2026",
  tiles: [
    { label: "Time", value: "1 h 12 min" },
    { label: "Tasks", value: "64" },
    { label: "Accuracy", value: "78 %", sub: "50 of 64 right" },
    { label: "Streak", value: "6", sub: "best 11" },
    { label: "Dailys", value: "6 of 7" },
  ],
  gains: [
    { id: "a", text: "Spiralmodell: Phasen und Risikoanalyse", before: 0.21, after: 0.64 },
    { id: "b", text: "Ableitung der Exponentialfunktion", before: 0.42, after: 0.71 },
    { id: "c", text: "RAID 5: Parität über alle Platten", before: 0.5, after: 0.68 },
  ],
  losses: [
    { id: "d", text: "Montesquieu: Gewaltenteilung", before: 0.62, after: 0.45 },
    { id: "e", text: "Ökosystem: Stoffkreislauf Stickstoff", before: 0.4, after: 0.31 },
  ],
  answers: { howWas: "", weakSpots: "", focusText: "", mood: null, sleep: null, stress: null },
  focusStatIds: [],
  focusLabel: "",
  tree: [
    {
      id: "mathe",
      label: "Mathe LK",
      mastery: 0.5,
      statIds: ["m1", "m2"],
      children: [
        { id: "m1", label: "Ableitungsregeln", mastery: 0.6, statIds: ["m1"], statId: "m1", children: [] },
        { id: "m2", label: "Kurvendiskussion", mastery: 0.4, statIds: ["m2"], statId: "m2", children: [] },
      ],
    },
    { id: "bio", label: "Biologie", mastery: 0.3, statIds: ["b1"], children: [{ id: "b1", label: "Stickstoffkreislauf", mastery: 0.3, statIds: ["b1"], statId: "b1", children: [] }] },
  ],
  hasAiKey: true,
  alreadyDone: false,
};

export function createFakeWrapup(): WrapupService {
  return {
    load: async () => structuredClone(VM),
    save: async (_day, input) => ({
      notePath: "Studied.u/Journal/2026-W44.md",
      focusMessage: input.focusStatIds.length ? `Next week's Dailys spend a quarter of their time on ${input.focusStatIds.length} stats.` : "The Dailys stay as they are.",
    }),
    openNote() {},
  };
}
