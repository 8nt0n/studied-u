/**
 * Study days: a study day runs from the day start (default 04:00 local time) to the same time the next day,
 * so a session at 01:30 still counts for the evening before. Day keys are "YYYY-MM-DD".
 * All functions use the device's local time zone and are DST-safe (no fixed 24 h arithmetic on instants).
 */

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** A clock that always returns the given time (tests). `set` moves it. */
export function fixedClock(start: Date | string): Clock & { set(t: Date | string): void; advance(ms: number): void } {
  let t = new Date(start).getTime();
  return {
    now: () => new Date(t),
    set: (n) => void (t = new Date(n).getTime()),
    advance: (ms) => void (t += ms),
  };
}

/**
 * Debug "pretend today is" (DeviceSettings.debugToday): the same local time of day, on `day` instead of today's
 * calendar date. Empty/invalid `day` = the real time. Everything that stamps or plans (log, planner, mastery) then
 * acts as if it were that day.
 */
export function pretendNow(real: Date, day: string | null | undefined): Date {
  const m = day ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim()) : null;
  if (!m) return real;
  const t = new Date(real.getTime());
  t.setFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return t;
}

export const DEFAULT_DAY_START = "04:00";

/** "04:00" → 240 minutes after midnight. Invalid input → 240. */
export function parseDayStart(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return 240;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : 240;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Calendar date (local) of a Date as a day key. */
export function calendarDay(d: Date): string {
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseDayKey(day: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) throw new Error(`Invalid day key: ${day}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** The study day a moment belongs to. */
export function studyDay(at: Date, dayStart: string | number = DEFAULT_DAY_START): string {
  const start = typeof dayStart === "number" ? dayStart : parseDayStart(dayStart);
  const minutes = at.getHours() * 60 + at.getMinutes();
  if (minutes >= start) return calendarDay(at);
  return calendarDay(new Date(at.getFullYear(), at.getMonth(), at.getDate() - 1));
}

/** First moment of a study day (local time). */
export function studyDayStart(day: string, dayStart: string | number = DEFAULT_DAY_START): Date {
  const start = typeof dayStart === "number" ? dayStart : parseDayStart(dayStart);
  const [y, m, d] = parseDayKey(day);
  return new Date(y, m - 1, d, Math.floor(start / 60), start % 60);
}

/** First moment after a study day (= start of the next one). */
export function studyDayEnd(day: string, dayStart: string | number = DEFAULT_DAY_START): Date {
  return studyDayStart(addDays(day, 1), dayStart);
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = parseDayKey(day);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Whole days from `a` to `b` (b − a). */
export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = parseDayKey(a);
  const [by, bm, bd] = parseDayKey(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(day: string): number {
  const [y, m, d] = parseDayKey(day);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** ISO 8601 week, e.g. "2026-W43" (Journal file names). */
export function isoWeek(day: string): string {
  const [y, m, d] = parseDayKey(day);
  const t = new Date(Date.UTC(y, m - 1, d));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow); // Thursday of this week decides the year
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${pad(week)}`;
}

/** ISO timestamp for log lines (UTC, with milliseconds so events within a second keep their order). */
export function isoTimestamp(at: Date): string {
  return at.toISOString();
}
