// What the Session (TO-DO / runner) screen shows (mockups TODO.png / TODO-notification.png, plan §6.6).
// Owned by the Session screen agent. Time labels are derived in src/ui/session/format.ts and the
// running numbers by the task timer (src/ui/session/timer.ts); this file only carries the data.
import type { CalcGrade, CalcInput } from "../../core/calc/grade";
import type { LogEventInput } from "../../core/model/log";
import type { Task, TaskPayloads } from "../../core/model/task";
import type { SessionTotals, RepeatlyOffer } from "../../core/session/results";
import type { RunnerState, Step } from "../../core/session/runner";
import type { ShortGrade } from "../../core/tasks/ai";
import type { RouteParams } from "../routes";
import type { QuoteVM, SessionKind } from "./common";

export interface SessionVM {
  id: string;
  kind: SessionKind;
  /** Big title top left: "Daily", "Test-Prep", "Repeatly", "Focus", "Wrap-Up". */
  title: string;
  /** Consistency quote under the title. */
  quote: QuoteVM;
  /** Timeline on the left: subject -> topics with the time left. */
  subjects: TimelineSubjectVM[];
  /** The 1000x1000 task square on the right (the bordered panel). */
  task: TaskSquareVM;
  /**
   * The "Time's almost up" toast as the session is opened (null = not showing). Informational: the screen
   * derives the live toast from the task timer (it shows at <= 5 s left), so this mirrors task.secondsLeft.
   */
  toast: ToastVM | null;
}

/** done = green dot/line, active = filled green dot (running), pending = hollow dot + dotted line. */
export type ProgressState = "done" | "active" | "pending";

export interface TimelineSubjectVM {
  id: string;
  /** "Informatik Systeme" */
  name: string;
  /** Fixed time for this subject in the session (plan §6.1); pending subjects show it ("3 min"). */
  budgetSeconds: number;
  /** Time left for this subject when the screen opens; the active one counts down ("1:19 min"). */
  remainingSeconds: number;
  state: ProgressState;
  topics: TimelineTopicVM[];
}

export interface TimelineTopicVM {
  id: string;
  /** "Wasserfallmodell" */
  name: string;
  /** Planned time for the topic; pending topics show it ("1min"). */
  budgetSeconds: number;
  /** Time left when the screen opens; done = 0 ("0:00min"), the active one counts down ("0:36min"). */
  remainingSeconds: number;
  state: ProgressState;
}

export type TaskType =
  | "flashcard"
  | "mc"
  | "cloze"
  | "match"
  | "order"
  | "numeric"
  | "short"
  | "label"
  | "explain"
  | "podcast"
  | "html";

export interface TaskSquareVM {
  taskId: string;
  /** Heading inside the task panel: "Informatik Systeme". */
  subjectName: string;
  type: TaskType;
  /** type "label": an image with boxes to click (the imported label quizzes, plan §4.3). */
  label?: LabelTaskVM;
  /** type "html": a hand-made quiz page from the vault, resolved with services.resourceUrl(). */
  html?: { vaultPath: string };
  /** Timer (plan §6.6): estSeconds per task, +30 s once via the toast. */
  estSeconds: number;
  /** Seconds left when the screen opens (<= 5 opens with the toast showing). */
  secondsLeft: number;
  /** The +30 s top-up was already used for this task. */
  extended: boolean;
}

/**
 * A label quiz (the vault's quizzes/<name>/index.html + main.png): the `terms` array 1:1, plus the
 * header texts. Phase 0 draws it as a static stand-in that looks like the quiz page in the mockup.
 */
export interface LabelTaskVM {
  /** "Interaktives Spiralmodell Quiz" */
  title: string;
  /** "Finde und klicke auf den gesuchten Begriff:" */
  prompt: string;
  /** Vault path of the quiz image (main.png), resolved with services.resourceUrl(). */
  imagePath: string;
  /** Natural size of the image in px (Spiralmodell's main.png: 866 x 540). */
  imageWidth: number;
  imageHeight: number;
  /** The boxes, positions in % of the image, like the quiz's terms array. */
  terms: LabelTermVM[];
  /** Index into terms of the term asked for right now ("Grobentwurf"). */
  target: number;
  /** How many terms were found already ("Fortschritt: 0 / 20 gefunden"). */
  found: number;
}

export interface LabelTermVM {
  name: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ToastVM {
  secondsLeft: number;
}

// ---- live session (Phase 2): the screen is driven by the core runner (src/core/session/runner.ts) ------------------

/** A session ready to run: the runner state to start from (fresh or resumed) and the tasks of its plan. */
export interface LiveSessionVM {
  kind: SessionKind;
  title: string;
  quote: QuoteVM;
  /** startSession / resumeSession result; `events` are not logged yet (the screen logs them at once). */
  step: Step;
  /** Task id → task, for every plan item. */
  tasks: Record<string, Task>;
  /** Preview only: time already used on the first task (e.g. 5 s left to show the toast). */
  elapsedMs?: number;
}

export type RepeatlyChoice = "today" | "tomorrow" | "no";

/** One stat on the Results screen (before → after mastery 0–1). */
export interface ResultStatVM {
  id: string;
  /** The stat's text. */
  name: string;
  /** "Informatik Systeme · Spiralmodell" */
  where: string;
  before: number;
  after: number;
  delta: number;
}

export interface ResultsVM {
  session: string;
  title: string;
  up: ResultStatVM[];
  down: ResultStatVM[];
  /** "Needs another look": skipped / timed out / rated Again (never in up/down). */
  again: ResultStatVM[];
  /** Practised stats without a visible change. */
  same: number;
  totals: SessionTotals;
  repeatly: RepeatlyOffer | null;
}

/** What the live Session screen needs (fake in the preview: src/ui/fake/session.ts). */
export interface SessionService {
  /** Resumes today's unfinished session (unless params.fresh = "1") or plans a new one. */
  open(params: RouteParams): Promise<LiveSessionVM>;
  /** Appends runner events to the log, in order (the crash-safe progress). */
  log(events: LogEventInput[]): void;
  /** AI grading of a short answer; offline → `{ok: false, selfRating}` (model answer + 4 buttons). */
  gradeShort(payload: TaskPayloads["short"], answer: string, subject?: string): Promise<ShortGrade>;
  /** AI grading of a calculation (plan §15.6); offline → `{ok: false, selfRating}` (reference + capped buttons). */
  gradeCalc(payload: TaskPayloads["calc"], statIds: readonly string[], input: CalcInput, subject?: string): Promise<CalcGrade>;
  /** srcdoc of an html task: inline HTML or the vault file (images inlined), wrapped with CSP + kit (core/html/kit.ts). */
  htmlSource(payload: TaskPayloads["html"], seed?: string): Promise<string>;
  /** Blob URL of a podcast's audio; the caller revokes it. Rejects when the file isn't on this device. */
  podcastAudio(payload: TaskPayloads["podcast"]): Promise<string>;
  /** Results of a finished (or aborted) run. */
  results(state: RunnerState): Promise<ResultsVM>;
  /** Repeatly offer on the Results screen. Phase 4 builds the session; until then a stub. Returns a short message. */
  offerRepeatly(offer: RepeatlyOffer, choice: RepeatlyChoice): Promise<string>;
}
