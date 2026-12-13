// Drives the live Session screen with the pure core runner (src/core/session/runner.ts): holds the RunnerState in
// $state, logs every step's events at once (crash-safe progress), ticks the task clock, pauses while the page is
// hidden (plan §6.6 "Leaving Obsidian: the timer pauses"), shows the graded answer before the next task (briefly, or
// until "Next" for AI feedback) and loads the Results once the session has ended.
import type { Task } from "../../core/model/task";
import * as R from "../../core/session/runner";
import type { GradeResult, PresentedTask } from "../../core/tasks";
import { feedbackHoldMs, gradeAnswer, presentFor, submitInput, verdict, type TaskAnswer, type Verdict } from "../tasks/model";
import { inputBlocked } from "./guards";
import type { LiveSessionVM, ResultsVM, SessionService } from "../vm/session";

/** Longest step counted at once; a WebView frozen without a visibility change can't eat the task. */
const MAX_STEP_MS = 1000;

export interface ShownTask {
  index: number;
  task: Task;
  presented: PresentedTask;
}

export interface Feedback extends ShownTask {
  result: GradeResult;
  verdict: Verdict;
}

export class SessionController {
  state: R.RunnerState;
  /** The answered task while its feedback shows (the clock of the next task waits). */
  feedback: Feedback | null = $state.raw(null);
  results: ResultsVM | null = $state.raw(null);
  error: string | null = $state(null);
  /** A renderer waits (AI grading): the clock stops. */
  busy = $state(false);
  /** Plan index of the answered task that was flagged while its feedback showed. */
  flaggedFeedback: number | null = $state(null);
  private holdTimer: number | null = null;
  private presentedCache = new Map<number, PresentedTask>();

  constructor(
    private readonly svc: SessionService,
    readonly vm: LiveSessionVM,
  ) {
    this.state = $state.raw(vm.step.state);
    this.log(vm.step.events);
    this.apply({ state: this.state, events: [] });
    if (vm.elapsedMs) this.apply(R.tick(this.state, vm.elapsedMs));
  }

  private log(events: R.Step["events"]): void {
    if (events.length) this.svc.log(events);
  }

  private apply(step: R.Step): void {
    this.log(step.events);
    const pass = R.passUnavailable(step.state, (id) => !!this.vm.tasks[id]);
    this.log(pass.events);
    this.state = pass.state;
    if (step.state.ended && !this.feedback) void this.finish();
  }

  /** The task on screen: the answered one while feedback shows, else the running one. */
  get shown(): ShownTask | null {
    if (this.feedback) return this.feedback;
    const cur = R.current(this.state);
    if (!cur) return null;
    const task = this.vm.tasks[cur.item.task];
    if (!task) return null;
    let presented = this.presentedCache.get(cur.index);
    if (!presented || presented.task !== task) {
      presented = presentFor(task, this.state.session);
      this.presentedCache.set(cur.index, presented);
    }
    return { index: cur.index, task, presented };
  }

  get clock() {
    return R.current(this.state);
  }

  tickBy = (ms: number): void => {
    if (inputBlocked(this)) return;
    this.apply(R.tick(this.state, Math.min(ms, MAX_STEP_MS)));
  };

  answer = (answer: TaskAnswer): void => {
    const shown = this.shown;
    if (!shown || this.feedback || R.current(this.state)?.index !== shown.index) return;
    let result: GradeResult;
    try {
      result = gradeAnswer(shown.task, answer);
    } catch (e) {
      this.error = String(e);
      return;
    }
    const v = verdict(shown.task.type, result);
    const hold = feedbackHoldMs(shown.task.type, v);
    if (hold !== 0) this.feedback = { ...shown, result, verdict: v };
    this.apply(R.submit(this.state, submitInput(result)));
    if (hold) this.holdTimer = window.setTimeout(this.next, hold);
  };

  /** Ends the feedback and shows the next task (or the results). */
  next = (): void => {
    if (this.holdTimer) window.clearTimeout(this.holdTimer);
    this.holdTimer = null;
    if (!this.feedback) return;
    this.feedback = null;
    if (this.state.ended) void this.finish();
  };

  skip = (): void => {
    if (!inputBlocked(this)) this.apply(R.skip(this.state));
  };

  /**
   * Flag button (plan §4.3). On the running task it closes the item without a rating (runner flag); on an answered
   * task (its feedback shows) it only disables the task for later, and the answer keeps its rating.
   */
  flag = (reason: R.FlagReason): void => {
    const fb = this.feedback;
    if (fb) {
      if (this.flaggedFeedback === fb.index) return;
      this.flaggedFeedback = fb.index;
      this.log([{ ev: "flag_task", task: fb.task.id, reason }]);
      return;
    }
    if (!inputBlocked(this)) this.apply(R.flag(this.state, reason));
  };

  /** The flag reasons opened on a feedback: it waits for "Next" (a no-op since beta.7, where all feedback waits). */
  keepFeedback = (): void => {
    if (this.holdTimer) window.clearTimeout(this.holdTimer);
    this.holdTimer = null;
  };

  extend = (): void => {
    if (!inputBlocked(this)) this.apply(R.extend(this.state));
  };
  dismissToast = (): void => this.apply(R.dismissToast(this.state));
  setBusy = (busy: boolean): void => {
    this.busy = busy;
  };

  pause = (): void => {
    this.state = R.pause(this.state);
  };

  resume = (): void => {
    this.state = R.resume(this.state);
  };

  private async finish(): Promise<void> {
    if (this.results) return;
    try {
      this.results = await this.svc.results(this.state);
    } catch (e) {
      this.error = String(e);
    }
  }

  /** Starts the clock; returns the cleanup (use as an $effect's return). */
  start(intervalMs = 100): () => void {
    const doc = document;
    const win = doc.defaultView ?? window;
    let last = win.performance.now();
    const id = win.setInterval(() => {
      const now = win.performance.now();
      const delta = now - last;
      last = now;
      if (doc.visibilityState !== "hidden") this.tickBy(delta);
    }, intervalMs);
    const onVisibility = () => {
      last = win.performance.now();
      if (doc.visibilityState === "hidden") this.pause();
      else this.resume();
    };
    doc.addEventListener("visibilitychange", onVisibility);
    return () => {
      win.clearInterval(id);
      doc.removeEventListener("visibilitychange", onVisibility);
      if (this.holdTimer) window.clearTimeout(this.holdTimer);
    };
  }
}
