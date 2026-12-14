// Pure logic of the Calendar screen (no Svelte, no DOM): which square/event the route params select,
// what a past exam needs, how an entered grade recolors its square. Unit-tested in model.test.ts.
import type { RouteParams } from "../router.svelte";
import type { CalendarEventVM, CalendarVM } from "../vm/calendar";
import type { DayKind, DaySquareVM, IsoDate, MonthVM } from "../vm/common";
import { tr, weekdayName } from "../../core/i18n";

/** What the right side of the page shows. */
export type CalendarSelection =
  | { mode: "none"; square: null }
  /** A day without events: short summary of the day. */
  | { mode: "day"; square: DaySquareVM }
  /** Several events on one day: the small selector comes first (plan §7.2). */
  | { mode: "selector"; square: DaySquareVM; events: CalendarEventVM[] }
  /** One event open in the panel. siblings = all events of that day (length > 1 -> "back to the selector"). */
  | { mode: "event"; square: DaySquareVM | null; event: CalendarEventVM; siblings: CalendarEventVM[] };

export function allSquares(months: MonthVM[]): DaySquareVM[] {
  return months.flatMap((m) => m.rows.flat());
}

export function squareByDate(months: MonthVM[], date: IsoDate): DaySquareVM | null {
  return allSquares(months).find((s) => s.date === date) ?? null;
}

/** The square whose eventIds contain the event. */
export function squareOfEvent(months: MonthVM[], eventId: string): DaySquareVM | null {
  return allSquares(months).find((s) => s.eventIds.includes(eventId)) ?? null;
}

/** Events of a square: its eventIds first (in order), then events dated that day that no square lists. */
export function eventsOfSquare(vm: CalendarVM, square: DaySquareVM): CalendarEventVM[] {
  const byId = new Map(vm.events.map((e) => [e.id, e]));
  const out: CalendarEventVM[] = [];
  for (const id of square.eventIds) {
    const event = byId.get(id);
    if (event && !out.includes(event)) out.push(event);
  }
  for (const event of vm.events) {
    if (event.date === square.date && !out.includes(event) && !squareOfEvent(vm.months, event.id)) out.push(event);
  }
  return out;
}

/**
 * Square for a `day` param. Normally simply the square of that date. If that square has no events but
 * another square carries an event dated that day, that square wins: the fake data draws the 26.10 exam
 * on the 27th square (Calendar.png, see CLAUDE.md "Known mockup inconsistencies"). With real data both
 * are the same square, so the rule never changes anything there.
 */
export function squareForDay(vm: CalendarVM, day: IsoDate): DaySquareVM | null {
  const exact = squareByDate(vm.months, day);
  if (exact && exact.eventIds.length > 0) return exact;
  for (const event of vm.events) {
    if (event.date !== day) continue;
    const carrier = squareOfEvent(vm.months, event.id);
    if (carrier) return carrier;
  }
  return exact;
}

/**
 * Route params -> selection.
 *  - `event=<id>`: that event in the panel (its square gets the outline).
 *  - `day=<iso>`: that day; 0 events -> day summary, 1 -> its panel, several -> selector.
 *  - both: the event, with the day's other events reachable through the selector.
 */
export function resolveSelection(vm: CalendarVM, params: RouteParams): CalendarSelection {
  const eventId = params.event;
  const day = params.day;

  if (eventId) {
    const event = vm.events.find((e) => e.id === eventId);
    if (event) {
      const dayParamSquare = day ? squareForDay(vm, day) : null;
      const square =
        dayParamSquare && eventsOfSquare(vm, dayParamSquare).includes(event)
          ? dayParamSquare
          : (squareOfEvent(vm.months, event.id) ?? squareByDate(vm.months, event.date));
      const siblings = square ? eventsOfSquare(vm, square) : [event];
      return { mode: "event", square, event, siblings: siblings.includes(event) ? siblings : [event] };
    }
  }

  if (day) {
    const square = squareForDay(vm, day);
    if (!square) return { mode: "none", square: null };
    const events = eventsOfSquare(vm, square);
    if (events.length === 0) return { mode: "day", square };
    if (events.length === 1) return { mode: "event", square, event: events[0], siblings: events };
    return { mode: "selector", square, events };
  }

  return { mode: "none", square: null };
}

/** Route params for a tap on a square: opens it, or closes the panel when it is already selected. */
export function paramsForSquareTap(selection: CalendarSelection, square: DaySquareVM): RouteParams {
  if (selection.square && selection.square.date === square.date) return {};
  return { day: square.date };
}

export function isPast(date: IsoDate, today: IsoDate): boolean {
  return date < today;
}

/** A past exam without Notenpunkte: orange square, the panel asks for the grade + upload. */
export function needsGrade(event: CalendarEventVM, today: IsoDate): boolean {
  return event.kind === "exam" && isPast(event.date, today) && event.grade === null;
}

/** "12", " 7 " -> number; anything that is not a whole number 0..15 -> null. */
export function parseGrade(input: string): number | null {
  const text = input.trim();
  if (!/^\d{1,2}$/.test(text)) return null;
  const value = Number(text);
  return value >= 0 && value <= 15 ? value : null;
}

/** Notenpunkte -> square color on the same scale as the legend (0-3 = failing = darkest). */
export function gradeKind(points: number): DayKind {
  if (points >= 13) return "g4";
  if (points >= 10) return "g3";
  if (points >= 7) return "g2";
  if (points >= 4) return "g1";
  return "missed";
}

/**
 * Stores a grade in the (screen-local) view model and recolors the exam's square: once every exam of
 * that day has a grade, the square takes the color of their average and gets the `graded` marker.
 * Mutates vm in place (it is the screen's own $state copy).
 */
export function applyGrade(vm: CalendarVM, eventId: string, points: number): void {
  const event = vm.events.find((e) => e.id === eventId);
  if (!event) return;
  event.grade = points;
  const square = squareOfEvent(vm.months, eventId) ?? squareByDate(vm.months, event.date);
  if (!square) return;
  const exams = eventsOfSquare(vm, square).filter((e) => e.kind === "exam");
  if (exams.some((e) => e.grade === null)) return;
  const average = exams.reduce((sum, e) => sum + (e.grade ?? 0), 0) / exams.length;
  square.kind = gradeKind(Math.round(average));
  square.graded = true;
}

/** "2026-10-26" -> "Monday" (calendar date, no time zone involved). */
export function weekdayOf(date: IsoDate): string {
  const [y, m, d] = date.split("-").map(Number);
  return weekdayName(new Date(Date.UTC(y, m - 1, d)).getUTCDay());
}

/** "2026-10-26" -> "26.10.2026" */
export function germanDate(date: IsoDate): string {
  const [y, m, d] = date.split("-");
  return `${d}.${m}.${y}`;
}

/** Text of the day summary (a day without events). */
export function dayStatus(kind: DayKind, date: IsoDate, today: IsoDate): string {
  switch (kind) {
    case "missed":
      return tr("Missed: none of the planned work was done.");
    case "g1":
      return tr("A little of the planned work was done.");
    case "g2":
      return tr("About half of the planned work was done.");
    case "g3":
      return tr("Most of the planned work was done.");
    case "g4":
      return tr("Everything done, plus extra sessions.");
    case "today":
      return tr("Today. Finish your Daily to color this square.");
    case "grade-open":
      return tr("A test without a grade.");
    case "exam":
      return tr("An exam is planned on this day.");
    case "future":
      return isPast(date, today) ? tr("No data for this day.") : tr("Nothing planned yet.");
  }
}

/** Short label for a selector row / aria text. */
export function eventStatus(event: CalendarEventVM, today: IsoDate): string {
  if (event.kind !== "exam") return tr("Event");
  if (needsGrade(event, today)) return tr("Exam · grade missing");
  if (event.grade !== null) return tr("Exam · {grade} points", { grade: event.grade });
  return isPast(event.date, today) ? tr("Exam") : tr("Upcoming exam");
}

/** Color class of the little marker in front of an event (selector rows). */
export function eventKind(event: CalendarEventVM, today: IsoDate): DayKind {
  if (event.kind !== "exam") return "today";
  if (needsGrade(event, today)) return "grade-open";
  if (event.grade !== null) return gradeKind(event.grade);
  return isPast(event.date, today) ? "g2" : "exam";
}

/** Tick state of a scope editor row: all / some / none of its stats are in the scope. */
export function scopeTick(node: { statIds: string[] }, scope: ReadonlySet<string>): "all" | "some" | "none" {
  const n = node.statIds.filter((id) => scope.has(id)).length;
  return n === 0 ? "none" : n === node.statIds.length ? "all" : "some";
}

/** Adds or removes ids (sorted, unique). */
export function toggleIds(scope: readonly string[], ids: readonly string[], on: boolean): string[] {
  const set = new Set(scope);
  for (const id of ids) {
    if (on) set.add(id);
    else set.delete(id);
  }
  return [...set].sort();
}

/** "62 %" for readiness 0..1. */
export function percent(value: number): string {
  return `${Math.round(value * 100)} %`;
}

/** Month list: index of the month that should be at the top when the page opens (initialMonth, else today's − 1). */
export function initialMonthIndex(vm: Pick<CalendarVM, "months" | "today" | "initialMonth">): number {
  const keys = vm.months.map((m) => m.key);
  const wanted = vm.initialMonth ?? vm.today.slice(0, 7);
  const i = keys.indexOf(wanted);
  if (i < 0) return 0;
  return vm.initialMonth ? i : Math.max(0, i - 1);
}
