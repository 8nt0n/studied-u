// When the Session screen ignores clock ticks and the Skip / +30 s buttons. Pure, unit-tested.

export interface InputState {
  feedback: unknown;
  busy: boolean;
  results: unknown;
}

/**
 * True while the answered task's feedback shows, a renderer waits for the AI grade, or the results are up. While
 * the AI grades, a Skip would close the task and the late grade would land on the next one.
 */
export function inputBlocked(s: InputState): boolean {
  return !!s.feedback || s.busy || !!s.results;
}
