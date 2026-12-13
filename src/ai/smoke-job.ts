/** The one small structured job used by scripts/ai-smoke.mjs and replayed in tests/ai/replay.test.ts. */
export const SMOKE_JOB = {
  system: "You grade a short answer of a German high-school student. Be brief.",
  prompt:
    "Question: Was ist ein Primärschlüssel in einer relationalen Datenbank?\n" +
    "Rubric: eindeutig identifizierend (1 Punkt), nicht leer/NULL (1 Punkt).\n" +
    "Student answer: Ein Attribut, das jeden Datensatz eindeutig identifiziert.\n" +
    "Give a score from 0 to 2 and one sentence of feedback in German.",
  schema: {
    type: "object",
    properties: {
      score: { type: "integer", minimum: 0, maximum: 2 },
      feedback: { type: "string" },
    },
    required: ["score", "feedback"],
  },
} as const;

export interface SmokeResult {
  score: number;
  feedback: string;
}
