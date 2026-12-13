// Home sidebar view models from the core calendar logic (src/core/session/calendar.ts). Pure (no Obsidian imports),
// tested in tests/obsidian/home-vm.test.ts; src/obsidian/loop.ts feeds it the merged log.

import { weekday } from "../core/clock";
import type { SessionKind } from "../core/model/session";
import { monthScore, squareKind, type DayRecord, type ExamDay, type Streak, type TodoDay } from "../core/session/calendar";
import type { DaySquareVM, EmojiFile, MonthVM } from "../ui/vm/common";
import type { StreakVM, TodoDayVM, UpcomingVM } from "../ui/vm/home";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const TODO_ICONS: Record<SessionKind, EmojiFile> = {
  daily: "desktop_computer_3d.png",
  testprep: "memo_3d.png",
  repeatly: "repeat_button_3d.png",
  focus: "bullseye_3d.png",
  wrapup: "check_mark_button_3d.png",
};

/** "2026-10-23" → "23.10.2026". */
export function dateLabel(day: string): string {
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}

export const weekdayName = (day: string) => WEEKDAYS[weekday(day)]!;

/**
 * The month of `today` as the Calendar page draws it: rows of 10 squares (a 31st day stays on the third row),
 * colors from the day records. Days before the first active day are drawn as "future" (blank), not as missed.
 */
export function monthVM(
  today: string,
  records: ReadonlyMap<string, DayRecord>,
  since: string | null,
  exams: readonly ExamDay[] = [],
  o: { key?: string; eventIds?: ReadonlyMap<string, string[]> } = {},
): MonthVM {
  const key = o.key ?? today.slice(0, 7);
  const [y, m] = key.split("-").map(Number) as [number, number];
  const days = new Date(y, m, 0).getDate();
  const squares: DaySquareVM[] = [];
  for (let d = 1; d <= days; d++) {
    const date = `${key}-${String(d).padStart(2, "0")}`;
    // Past exams stay orange / grade-colored even before the first active day.
    const before = date < today && (since === null || date < since) && !exams.some((e) => e.date === date);
    const k = before ? { kind: "future" as const } : squareKind(date, today, records, exams);
    const sq: DaySquareVM = { date, day: d, kind: k.kind, eventIds: [...(o.eventIds?.get(date) ?? [])] };
    if (k.graded) sq.graded = true;
    squares.push(sq);
  }
  return {
    key,
    label: MONTHS[m - 1]!,
    score: since === null || key > today.slice(0, 7) ? null : monthScore(records, key, today, since),
    rows: [squares.slice(0, 10), squares.slice(10, 20), squares.slice(20)],
  };
}

export function streakVM(s: Streak): StreakVM {
  return { days: s.current, valueLabel: `${s.current} ${s.current === 1 ? "Day" : "Days"}`, caption: "Streak", icon: "fire_3d.png" };
}

export function todoDaysVM(days: readonly TodoDay[]): TodoDayVM[] {
  return days.map((d) => ({
    label: d.label,
    date: d.day,
    dateLabel: dateLabel(d.day),
    items: d.items.map((it) => ({
      id: it.id,
      kind: it.kind,
      title: it.title,
      minutes: it.minutes,
      weekday: WEEKDAYS[d.weekday]!,
      icon: TODO_ICONS[it.kind],
      done: it.done,
      sessionId: it.sessionId,
    })),
  }));
}

/** "2026-10" → "2026-12" (n months later, n may be negative). */
export function addMonths(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/**
 * Months of the Calendar page: from the first active month (or the earliest event, at most 12 months back) to two
 * months after today's.
 */
export function calendarMonths(today: string, since: string | null, eventDates: readonly string[] = []): string[] {
  const now = today.slice(0, 7);
  const floor = addMonths(now, -12);
  let first = since && since.slice(0, 7) < now ? since.slice(0, 7) : now;
  for (const d of eventDates) if (d.slice(0, 7) < first && d.slice(0, 7) >= floor) first = d.slice(0, 7);
  const out: string[] = [];
  for (let k = first; k <= addMonths(now, 2); k = addMonths(k, 1)) out.push(k);
  return out;
}

/** Home "Upcoming" rows from core upcomingEvents (days left, tap → calendar with the event open). `packs`: exam ids with a quiz pack. */
export function upcomingVM(items: readonly { event: { id: string; title: string; date: string; type: string }; daysLeft: number }[], packs?: { has(id: string): boolean }): UpcomingVM[] {
  return items.map(({ event, daysLeft }) => ({
    id: `upcoming-${event.id}`,
    eventId: event.id,
    title: event.title,
    daysLeft,
    weekday: weekdayName(event.date),
    date: event.date,
    dateLabel: dateLabel(event.date),
    ...(packs?.has(event.id) ? { pack: true } : {}),
  }));
}
