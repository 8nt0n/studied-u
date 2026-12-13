// Fake data shared by more than one screen: the three calendar months (Home's mini calendar shows
// October) and the music player. Square colors are sampled pixel by pixel from Calendar.png.
import type { DayKind, DaySquareVM, MonthVM, MusicVM } from "../vm/common";

const CODE: Record<string, DayKind> = {
  m: "missed",
  "1": "g1",
  "2": "g2",
  "3": "g3",
  "4": "g4",
  o: "grade-open",
  t: "today",
  e: "exam",
  f: "future",
};

/**
 * Builds a month from rows of one-letter codes (see CODE). Day numbers follow the position:
 * row 1 = days 1-10, row 2 = 11-20, row 3 = 21-30/31, exactly as the squares sit in Calendar.png.
 */
export function monthFromCodes(
  key: string,
  label: string,
  score: number | null,
  rows: string[],
  events: Record<number, string[]> = {},
): MonthVM {
  let day = 0;
  return {
    key,
    label,
    score,
    rows: rows.map((row) =>
      [...row].map((code): DaySquareVM => {
        day += 1;
        const kind = CODE[code];
        if (!kind) throw new Error(`unknown day code "${code}" in ${key}`);
        return { date: `${key}-${String(day).padStart(2, "0")}`, day, kind, eventIds: events[day] ?? [] };
      }),
    ),
  };
}

export const fakeSeptember: MonthVM = monthFromCodes("2026-09", "Sep", 84, [
  "44441mmm33",
  "3323233221",
  "3113133443",
]);

/**
 * NOTE: Calendar.png draws "today" (blue) on the 24th square and the exam (purple) on the 27th,
 * while Home says today is 23.10.2026 and the exam is Monday 26.10.2026. The squares are kept exactly
 * where the mockup draws them (pixel comparison); the exam event itself keeps the 26.10 label.
 * Orange squares (days 2 and 14) are past exams without a grade.
 */
export const fakeOctober: MonthVM = monthFromCodes(
  "2026-10",
  "Oct",
  89,
  ["3o34334433", "344o1111mm", "333tffeffff"],
  { 2: ["exam-mathe-klausur"], 14: ["exam-geschichte-test"], 27: ["exam-informatik-systeme"] },
);

export const fakeNovember: MonthVM = monthFromCodes("2026-11", "Nov", null, [
  "ffffffffff",
  "ffffffffff",
  "ffffffffff",
]);

/** Deterministic pseudo waveform (40 bars) for the music player. */
function waveform(n: number): number[] {
  const out: number[] = [];
  let seed = 7;
  for (let i = 0; i < n; i++) {
    seed = (seed * 9301 + 49297) % 233280;
    out.push(Math.round((0.25 + 0.75 * (seed / 233280)) * 100) / 100);
  }
  return out;
}

export const fakeMusic: MusicVM = {
  title: "Lofi Study",
  category: "lofi",
  coverPath: null,
  playing: false,
  waveform: waveform(40),
  library: [
    {
      id: "lofi",
      label: "Lofi",
      tracks: [
        { title: "Lofi Study", category: "lofi", coverPath: null, generated: false },
        { title: "Rainy Window", category: "lofi", coverPath: null, generated: false },
        { title: "Late Night Notes", category: "lofi", coverPath: null, generated: false },
      ],
    },
    {
      id: "rain",
      label: "Rain",
      tracks: [{ title: "Rain on Glass", category: "rain", coverPath: null, generated: false }],
    },
    {
      id: "noise",
      label: "Noise",
      tracks: [
        { title: "White Noise", category: "noise", coverPath: null, generated: true },
        { title: "Pink Noise", category: "noise", coverPath: null, generated: true },
        { title: "Brown Noise", category: "noise", coverPath: null, generated: true },
      ],
    },
  ],
};
