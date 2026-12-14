// Time labels of the session timeline, spelled exactly like TODO.png:
//   subject header  "1:19 min" (running / done)   "3 min" (pending, whole minutes)
//   topic row       "0:36min"  (running / done)   "1min"  (pending, whole minutes)
// The labels show the time LEFT (done topics read 0:00, the running one counts down with the task timer,
// pending ones show their budget). That is the only reading under which both mockups agree:
// Spiralmodell goes 0:36 -> 0:05 while the toast says 5 s are left.
import type { ProgressState } from "../vm/session";
import { tr } from "../../core/i18n";

/** 79 -> "1:19", 5 -> "0:05". Rounds up, so the label never reads 0:00 while time is left. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** A budget as drawn for pending items: whole minutes stay "3", anything else uses the clock form. */
function budget(seconds: number): string {
  return seconds % 60 === 0 ? String(seconds / 60) : clock(seconds);
}

export function subjectTimeLabel(state: ProgressState, budgetSeconds: number, remainingSeconds: number): string {
  return tr("{0} min", { "0": state === "pending" ? budget(budgetSeconds) : clock(remainingSeconds) });
}

export function topicTimeLabel(state: ProgressState, budgetSeconds: number, remainingSeconds: number): string {
  return tr("{0}min", { "0": state === "pending" ? budget(budgetSeconds) : clock(remainingSeconds) });
}
