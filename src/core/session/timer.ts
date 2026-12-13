// Per-task timer of the session runner (plan §6.6), as pure functions on an immutable state. Used by the core
// runner (runner.ts) and, re-exported from src/ui/session/timer.ts, by the screen.
// No Svelte, DOM or Obsidian here: the screen feeds it elapsed time (runner.svelte.ts) and draws
// what these functions derive. State diagram:
//
//   running --(<= 5 s left)--> warning --(tap toast, once)--> extended
//   running|warning|extended --(submit)--> answered
//   running|warning|extended --(skip button or time out)--> skipped
//
// The toast belongs to the warning phase: it shows while warning and not swiped away. After the
// +30 s top-up the task is "extended" and the toast does not come back for this task.

export const WARN_AT_MS = 5_000;
export const TOP_UP_MS = 30_000;

export type TimerPhase = "running" | "warning" | "extended" | "answered" | "skipped";
export type EndReason = "answer" | "skip" | "timeout";

export interface TaskTimer {
  /** Budget of the task (estSeconds), plus TOP_UP_MS once it was topped up. */
  readonly budgetMs: number;
  readonly elapsedMs: number;
  /** The +30 s top-up was used (only once per task). */
  readonly extended: boolean;
  /** The toast was swiped away (it stays away for this task). */
  readonly toastDismissed: boolean;
  /** null while the task runs. */
  readonly ended: EndReason | null;
  readonly warnAtMs: number;
  readonly topUpMs: number;
}

export interface TaskTimerOptions {
  /** Time already used, e.g. when a saved session is resumed (default 0). */
  elapsedMs?: number;
  extended?: boolean;
  warnAtMs?: number;
  topUpMs?: number;
}

/** A new timer for a task with the given budget (estSeconds). */
export function createTaskTimer(budgetSeconds: number, options: TaskTimerOptions = {}): TaskTimer {
  const topUpMs = options.topUpMs ?? TOP_UP_MS;
  const extended = options.extended ?? false;
  const base = Math.max(0, budgetSeconds * 1000);
  const timer: TaskTimer = {
    budgetMs: base + (extended ? topUpMs : 0),
    elapsedMs: 0,
    extended,
    toastDismissed: false,
    ended: null,
    warnAtMs: options.warnAtMs ?? WARN_AT_MS,
    topUpMs,
  };
  return advance(timer, options.elapsedMs ?? 0);
}

export function remainingMs(timer: TaskTimer): number {
  return Math.max(0, timer.budgetMs - timer.elapsedMs);
}

/** Whole seconds left as shown to the user (5.0 s and 4.2 s both read "5"; 0 only at the end). */
export function secondsLeft(timer: TaskTimer): number {
  return Math.ceil(remainingMs(timer) / 1000);
}

/** 0..1: share of the task's budget that is used up. */
export function progress(timer: TaskTimer): number {
  return timer.budgetMs <= 0 ? 1 : Math.min(1, timer.elapsedMs / timer.budgetMs);
}

export function phase(timer: TaskTimer): TimerPhase {
  if (timer.ended === "answer") return "answered";
  if (timer.ended) return "skipped";
  if (timer.extended) return "extended";
  return remainingMs(timer) <= timer.warnAtMs ? "warning" : "running";
}

export function isRunning(timer: TaskTimer): boolean {
  return timer.ended === null;
}

/** The "Time's almost up" toast is on screen. */
export function isToastVisible(timer: TaskTimer): boolean {
  return phase(timer) === "warning" && !timer.toastDismissed;
}

/** The toast still offers the +30 s top-up. */
export function canTopUp(timer: TaskTimer): boolean {
  return phase(timer) === "warning";
}

/** Lets time pass. Running out of time ends the task as skipped (timeout). */
export function advance(timer: TaskTimer, deltaMs: number): TaskTimer {
  if (timer.ended || !(deltaMs > 0)) return timer;
  const elapsedMs = Math.min(timer.budgetMs, timer.elapsedMs + deltaMs);
  return { ...timer, elapsedMs, ended: elapsedMs >= timer.budgetMs ? "timeout" : null };
}

/** Tap on the toast: +30 s, only while warning and only once per task. */
export function topUp(timer: TaskTimer): TaskTimer {
  if (!canTopUp(timer)) return timer;
  return { ...timer, budgetMs: timer.budgetMs + timer.topUpMs, extended: true };
}

/** Swipe on the toast: hides it; the time keeps running. */
export function dismissToast(timer: TaskTimer): TaskTimer {
  if (!isToastVisible(timer)) return timer;
  return { ...timer, toastDismissed: true };
}

/** Skip button. */
export function skip(timer: TaskTimer): TaskTimer {
  return timer.ended ? timer : { ...timer, ended: "skip" };
}

/** The task was submitted. */
export function answer(timer: TaskTimer): TaskTimer {
  return timer.ended ? timer : { ...timer, ended: "answer" };
}
