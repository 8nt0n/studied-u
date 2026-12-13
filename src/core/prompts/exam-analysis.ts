// Prompt of the exam analysis (plan §7.3, §9.2): pages of a graded exam as images + the stats of the exam's scope →
// per-question results, skill weaknesses, changed tasks for lost points, the teacher's question types.
// Fixed system text first (prefix cache); the exam and stats in the user prompt with temp ids.

import { GENERATE_SCHEMA, type GeneratedTask } from "./generate-tasks";

export const EXAM_ANALYSIS_SYSTEM = `You analyse a graded exam of a German high-school student (Oberstufe) from scanned pages or photos. The pages hold printed questions, the student's handwriting, and the teacher's corrections, usually in red: points per question, ticks, comments.

Read carefully and report only what you can really see. Never guess points: if a number is unreadable, use null and say so. Handwriting is hard: judge honestly how well you could read it.

- legibility: "good" = nearly everything readable; "partial" = the points are readable, parts of the handwriting are not; "poor" = you could not reliably read the points. legibilityNote: one short German sentence on what you could and could not read.
- questions: one entry per graded (sub)question, in order. label = its number as printed ("1a", "2"); summary = what was asked, one short German sentence; got/max = points achieved and possible as marked by the teacher (null if not visible); comment = the teacher's comment word for word (null if none); operator = the Operator of the question ("Berechne", "Begründe", …, null if none); stats = ids of the listed stats this question tests, only clear matches, may be empty.
- skills: weaknesses in HOW the student works that the listed stats do not cover and that show up in the marked mistakes, e.g. "Achtet beim Umformen auf Vorzeichen". Only with clear evidence, at most 3. An existing stat marked "skill" that fits goes into that question's stats instead. id = k1, k2 …; text = a German "Kann …" sentence, general, not tied to one exam; questions = labels of the questions that show it.
- tasks: for every question with lost points that has a stat or skill, one NEW practice task in the same exam style: same Operator and same kind of thinking, slightly changed (other numbers, function, example), never the original question and fully solvable on its own. Set "question" to the label, "stats" to its stat or skill ids, "level" 2 for apply/transfer questions and 1 only for pure recall. All task text in German, du-form. Use the types:
  - numeric: exam_question (the task text), answers (numbers; several = a set), tolerance (≥ 0), unit (or null).
  - short: exam_question, rubric (2–4 checkable key points), modelAnswer (2–4 sentences).
  - mc: exam_question, options (3–5, distinct), correct (one index), explanation.
  Prefer numeric for calculations whose result is a number, short otherwise. Check your own calculation. seconds = realistic time (30–600). Other fields null.
- questionTypes: 2–6 short German names of the kinds of questions in this exam ("Grenzwert berechnen", "Kurvendiskussion", …).

Formulas in LaTeX between $ signs.`;

const G = GENERATE_SCHEMA.properties.tasks.items.properties;

const TASK = {
  type: "object",
  properties: {
    question: { type: "string" },
    exam_question: { type: "string" },
    type: { type: "string", enum: ["numeric", "short", "mc"] },
    level: { type: "integer", minimum: 1, maximum: 2 },
    stats: G.stats,
    seconds: { type: "integer", minimum: 5, maximum: 600 },
    answers: G.answers,
    tolerance: G.tolerance,
    unit: G.unit,
    rubric: G.rubric,
    modelAnswer: G.modelAnswer,
    options: G.options,
    correct: G.correct,
    explanation: G.explanation,
  },
  required: ["question", "exam_question", "type", "level", "stats", "seconds"],
} as const;

export const EXAM_ANALYSIS_SCHEMA = {
  type: "object",
  properties: {
    legibility: { type: "string", enum: ["good", "partial", "poor"] },
    legibilityNote: { type: "string" },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          summary: { type: "string" },
          got: { type: "number", minimum: 0 },
          max: { type: "number", minimum: 0 },
          comment: { type: "string" },
          operator: { type: "string" },
          stats: { type: "array", items: { type: "string" } },
        },
        required: ["label", "summary", "stats"],
      },
    },
    skills: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: { id: { type: "string" }, text: { type: "string" }, questions: { type: "array", items: { type: "string" } } },
        required: ["id", "text", "questions"],
      },
    },
    tasks: { type: "array", maxItems: 20, items: TASK },
    questionTypes: { type: "array", items: { type: "string" } },
  },
  required: ["legibility", "legibilityNote", "questions", "skills", "tasks", "questionTypes"],
} as const;

export interface ExamQuestionRaw {
  label: string;
  summary: string;
  got?: number | null;
  max?: number | null;
  comment?: string | null;
  operator?: string | null;
  stats: string[];
}

export type ExamTaskRaw = Omit<GeneratedTask, "type" | "question"> & { type: "numeric" | "short" | "mc"; question: string; exam_question: string };

export interface ExamAnalysisResponse {
  legibility: "good" | "partial" | "poor";
  legibilityNote: string;
  questions: ExamQuestionRaw[];
  skills: { id: string; text: string; questions: string[] }[];
  tasks: ExamTaskRaw[];
  questionTypes: string[];
}
