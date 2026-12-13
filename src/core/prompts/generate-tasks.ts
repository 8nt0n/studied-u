// Prompt of the "generate tasks" job (plan §4.3 step 3, §9.2): stats + their source blocks → a few tasks per stat
// across levels 0–2. Fixed system text first (prefix cache); stats and blocks in the user prompt with temp ids.
// Output is one flat object per task (fields per type, the rest null), mapped and checked in core/tasks/ai.ts.

export const GENERATE_SYSTEM = `You write practice tasks for a German high-school student (Oberstufe, Abitur). Each task trains "atomic stats": small learning goals from the student's own notes ("Kann … erklären", "Weiß, dass …"). You get the stats with the note block they come from.

Write the requested number of tasks per stat at the requested levels. All task text in German, du-form, short and exam-like. Use only facts from the source block or basic, uncontroversial school knowledge that the stat clearly requires; never invent numbers, names or details the block does not support.
If the source block of a stat lacks what its tasks need (e.g. it only announces a list that is not there), write no tasks for that stat and still write the tasks for all the other stats. Decline only when no stat can get a task.

Levels:
- 0 = recognize / warm-up: "mc" (single answer, 3–4 options), "match" (3–5 pairs) or an easy "cloze".
- 1 = recall: "cloze", "order" (only for real sequences/processes, 3–7 steps), "numeric" (only for calculations), or a short "short" question asking to name/define.
- 2 = apply / transfer: "short" (explain, justify, compare, apply to a new example), a scenario "mc", or a "numeric" calculation with a new example.
Prefer varied types. A task may test several of the given stats when they belong together; list all of them in "stats".

Fields per type (all other fields null):
- mc: question, options (2–5, distinct, similar length, plausible distractors; no "alle"/"keine der genannten"), correct (index list, exactly ONE index unless the question says "Wähle alle richtigen"), explanation (1 sentence why).
- cloze: text with gaps written as {{0}}, {{1}} … (1–3 gaps, each marker exactly once, the answer must not appear elsewhere in the text), gaps (answer = 1–3 words; variants = other correct spellings/synonyms).
- match: question (instruction), pairs (left term, right short definition; 3–5 pairs, all distinct).
- order: question (instruction), steps in the CORRECT order.
- numeric: question, answers (numbers; several = a set like all Nullstellen), tolerance (≥ 0), unit (or null).
- short: question, rubric (2–4 key points a full answer must contain, each checkable), modelAnswer (2–4 sentences).
"seconds" = realistic time to answer (10–240).`;

/** Marks a type-specific field: optional here, so toStrictSchema makes it required-but-nullable. */
const nul = <T extends object>(s: T) => s;

export const GENERATE_SCHEMA = {
  type: "object",
  properties: {
    tasks: {
      type: "array",
      maxItems: 24,
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["mc", "cloze", "match", "order", "numeric", "short"] },
          level: { type: "integer", minimum: 0, maximum: 2 },
          stats: { type: "array", items: { type: "string" }, minItems: 1 },
          seconds: { type: "integer", minimum: 5, maximum: 600 },
          question: nul({ type: "string" }),
          options: nul({ type: "array", items: { type: "string" } }),
          correct: nul({ type: "array", items: { type: "integer" } }),
          explanation: nul({ type: "string" }),
          text: nul({ type: "string" }),
          gaps: nul({
            type: "array",
            items: { type: "object", properties: { answer: { type: "string" }, variants: { type: "array", items: { type: "string" } } }, required: ["answer"] },
          }),
          pairs: nul({ type: "array", items: { type: "object", properties: { left: { type: "string" }, right: { type: "string" } }, required: ["left", "right"] } }),
          steps: nul({ type: "array", items: { type: "string" } }),
          answers: nul({ type: "array", items: { type: "number" } }),
          tolerance: nul({ type: "number" }),
          unit: nul({ type: "string" }),
          rubric: nul({ type: "array", items: { type: "string" } }),
          modelAnswer: nul({ type: "string" }),
        },
        required: ["type", "level", "stats", "seconds"],
      },
    },
  },
  required: ["tasks"],
} as const;

export interface GeneratedTask {
  type: "mc" | "cloze" | "match" | "order" | "numeric" | "short";
  level: number;
  stats: string[];
  seconds: number;
  question?: string;
  options?: string[];
  correct?: number[];
  explanation?: string;
  text?: string;
  gaps?: { answer: string; variants?: string[] }[];
  pairs?: { left: string; right: string }[];
  steps?: string[];
  answers?: number[];
  tolerance?: number;
  unit?: string;
  rubric?: string[];
  modelAnswer?: string;
}

export interface GenerateResponse {
  tasks: GeneratedTask[];
}
