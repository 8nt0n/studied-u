/** Tasks (plan §4.1, §4.2). Payloads are type-specific. */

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
  | "html"
  | "calc";

export const TASK_TYPES: readonly TaskType[] = [
  "flashcard",
  "mc",
  "cloze",
  "match",
  "order",
  "numeric",
  "short",
  "label",
  "explain",
  "podcast",
  "html",
  "calc",
];

/** Teaches instead of testing: never graded, never rated, not counted into accuracy. */
export function isLesson(type: TaskType | undefined): boolean {
  return type === "explain" || type === "podcast";
}

/** Front, tap, back; graded by your own rating (4 buttons). Text is Markdown (MathJax allowed). */
export interface FlashcardPayload {
  front: string;
  back: string;
}

/** Question + 2–5 options, graded automatically. */
export interface McPayload {
  question: string;
  options: string[];
  /** Indexes into `options`; more than one = "select all that apply". */
  correct: number[];
  explanation?: string;
}

/** Text with gaps written as `{{0}}`, `{{1}}` … ; each gap has an answer plus accepted variants. */
export interface ClozePayload {
  text: string;
  gaps: { answer: string; variants?: string[] }[];
  /** Matching ignores case unless set. */
  caseSensitive?: boolean;
}

/** Pair terms with definitions, graded per pair. Stored in the correct pairing; the UI shuffles. */
export interface MatchPayload {
  prompt?: string;
  /** `statId` (optional) = the stat this pair tests, for per-stat part scores (§5.2). */
  pairs: { left: string; right: string; statId?: string }[];
}

/** Drag steps into order, partial credit. `steps` is the correct order; the UI shuffles. */
export interface OrderPayload {
  prompt: string;
  steps: string[];
}

/** Enter a value or a set of values, with tolerance. */
export interface NumericPayload {
  question: string;
  /** Expected values. With `set: true` the order doesn't matter (e.g. all Nullstellen). */
  answers: number[];
  set?: boolean;
  /** Absolute tolerance per value (default 0). */
  tolerance?: number;
  unit?: string;
}

/** One step of a `calc` reference solution, like a line of the teacher's EWB. */
export interface CalcStep {
  /** Markdown + MathJax. */
  text: string;
  /** Points for this step (default 1). */
  points?: number;
  /** Stats this step tests on its own (its verdict becomes their part score). */
  statIds?: string[];
}

/** A final value of a `calc` task: a number (`value`) or a term (`expr`, ASCII syntax of core/calc/expr.ts). */
export interface CalcFinal {
  /** "x_1", "f'(x)", "A" (MathJax allowed). */
  label: string;
  value?: number;
  expr?: string;
  /** Absolute tolerance for `value` (default: exact, or a typed decimal that rounds right). */
  tolerance?: number;
  unit?: string;
  /** Finals with the same `set` may be typed in any order (the two zeros x₁, x₂). */
  set?: string;
}

/**
 * Machine check of the reference solution (plan §15.6), in the ASCII syntax that both core/calc/expr.ts and sympy
 * (scripts/calc-check.py) read. `final` = index into `final[]`; a check either names a final or carries its own
 * `value` / `df` / `F` / `b`.
 */
export type CalcCheck =
  /** A term without variables has this value. */
  | { kind: "value"; expr: string; final?: number; value?: number }
  /** The finals are zeros of f. */
  | { kind: "root"; f: string; final: number[] }
  /** The finals solve lhs = rhs. */
  | { kind: "solve"; lhs: string; rhs: string; final: number[] }
  /** df (or the final's term) is the derivative of f. */
  | { kind: "derivative"; f: string; df?: string; final?: number }
  /** F (or the final's term) is an antiderivative of f. */
  | { kind: "antiderivative"; f: string; F?: string; final?: number }
  /** ∫ f from a to b. */
  | { kind: "integral"; f: string; a: string; b: string; final?: number; value?: number }
  /** lim f for x → at ("inf", "-inf" or a number); `diverges` for ±∞, `side` for one-sided limits. */
  | { kind: "limit"; f: string; at: string; final?: number; value?: number; diverges?: "+inf" | "-inf"; side?: "left" | "right" }
  /** Two terms are the same function (b or the final's term). */
  | { kind: "equal"; a: string; b?: string; final?: number };

/** A concrete calculation with your own working (plan §15.6), graded by the AI against a checked reference. */
export interface CalcPayload {
  /** Markdown + MathJax, with concrete numbers. */
  question: string;
  steps: CalcStep[];
  final: CalcFinal[];
  /** Typical mistakes in this task (the grader looks for them). */
  traps?: string[];
  /** Hint ladder; every opened hint lowers the best possible score by 25 points. */
  hints?: string[];
  /** Same task with other numbers (variants share a family). */
  family?: string;
  checks?: CalcCheck[];
  /** Name of the variable in `expr` finals and checks (default "x"). */
  variable?: string;
}

/** Free-text answer graded by the AI against a rubric of key points; offline: model answer + self-rating. */
export interface ShortPayload {
  question: string;
  rubric: string[];
  modelAnswer: string;
}

/** Click boxes on an image, graded per box. Coordinates are fractions (0–1) of the image size. */
export interface LabelPayload {
  /** Vault path of the image. */
  image: string;
  /** `statId` (optional) = the stat this box tests, for per-stat part scores (§5.2). */
  boxes: { x: number; y: number; w: number; h: number; answer: string; variants?: string[]; statId?: string }[];
  /** Word bank to pick from; if absent, free typing. */
  choices?: string[];
}

/** Mini lesson, not graded. Markdown. */
export interface ExplainPayload {
  title: string;
  markdown: string;
}

/** Two-person audio lesson, not graded. */
export interface PodcastPayload {
  title: string;
  /** Key points shown as text blocks; each appears when its turn is reached. */
  points: { text: string; turn: number }[];
  /** speaker 0 = Lina, 1 = Tom. */
  turns: { speaker: 0 | 1; text: string }[];
  /** Audio file, relative to the data folder: audio/<task id>.mp3 */
  audio: string;
  durationMs: number;
  /** Start of every word in ms, per turn. Estimated from the pauses in the audio (core/podcast/timing.ts). */
  timing: number[][];
}

/** Custom HTML in a sandbox (1000×1000 square); the quiz posts `{correct, total}` back. */
export interface HtmlPayload {
  /** Either inline HTML or a vault path to an .html file. */
  html?: string;
  file?: string;
}

export interface TaskPayloads {
  flashcard: FlashcardPayload;
  mc: McPayload;
  cloze: ClozePayload;
  match: MatchPayload;
  order: OrderPayload;
  numeric: NumericPayload;
  short: ShortPayload;
  label: LabelPayload;
  explain: ExplainPayload;
  podcast: PodcastPayload;
  html: HtmlPayload;
  calc: CalcPayload;
}

export type TaskLevel = 0 | 1 | 2;
/** "pack" = a quiz pack Claude made on the PC (plan §15, core/packs). */
export type TaskSource = "ai" | "card" | "quiz" | "exam" | "you" | "pack";

interface TaskBase<T extends TaskType> {
  id: string;
  type: T;
  /** Which atomic stats it tests. */
  statIds: string[];
  /** 0 = recognize / warm-up · 1 = recall · 2 = apply / transfer. */
  level: TaskLevel;
  /** AI estimate first, later learned from your real times. */
  estSeconds: number;
  payload: TaskPayloads[T];
  source: TaskSource;
  origin?: { file?: string; examId?: string; cardKey?: string };
  /** ISO time the task was created. */
  created?: string;
  /** ISO time of the last change (re-import with a new payload); the newest copy wins when device files merge. */
  updated?: string;
  /** ISO time it was retired (its pack was deleted, plan §15.3): the merge leaves it out, a re-import brings it back. */
  retired?: string;
}

/** Discriminated by `type`, so `task.payload` narrows after checking `task.type`. */
export type Task = { [T in TaskType]: TaskBase<T> }[TaskType];

/** tasks/<subject>/<device>.json content: each device writes only its own file; all are merged on read. */
export interface TaskBankFile {
  tasks: Task[];
}
