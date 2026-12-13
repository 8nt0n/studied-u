// Payload JSON schemas + deterministic sanity rules per task type (plan §4.1, §4.3). Used for AI output, imports
// and every task read from the bank (a broken hand-edited task is skipped, not shown).

import { validateSchema, type JsonSchema } from "../ai/schema";
import { TASK_TYPES, type Task, type TaskPayloads, type TaskType } from "../model/task";
import { verifyCalc } from "../calc/check";
import { spokenWords } from "../podcast/words";
import { normalizeAnswer } from "./text";

const str = (minLength = 1): JsonSchema => ({ type: "string", minLength });
const strList = (minItems = 0, maxItems?: number): JsonSchema => ({ type: "array", items: str(), minItems, ...(maxItems ? { maxItems } : {}) });
const frac: JsonSchema = { type: "number", minimum: 0, maximum: 1 };

/** JSON schema of each payload (the TaskPayloads interfaces). */
export const PAYLOAD_SCHEMAS: Record<TaskType, JsonSchema> = {
  flashcard: { type: "object", properties: { front: str(), back: str() }, required: ["front", "back"] },
  mc: {
    type: "object",
    properties: { question: str(), options: strList(2, 5), correct: { type: "array", items: { type: "integer", minimum: 0 }, minItems: 1 }, explanation: { type: "string" } },
    required: ["question", "options", "correct"],
  },
  cloze: {
    type: "object",
    properties: {
      text: str(),
      gaps: { type: "array", minItems: 1, items: { type: "object", properties: { answer: str(), variants: strList() }, required: ["answer"] } },
      caseSensitive: { type: "boolean" },
    },
    required: ["text", "gaps"],
  },
  match: {
    type: "object",
    properties: {
      prompt: { type: "string" },
      pairs: { type: "array", minItems: 2, maxItems: 8, items: { type: "object", properties: { left: str(), right: str(), statId: { type: "string" } }, required: ["left", "right"] } },
    },
    required: ["pairs"],
  },
  order: { type: "object", properties: { prompt: str(), steps: strList(3, 10) }, required: ["prompt", "steps"] },
  numeric: {
    type: "object",
    properties: {
      question: str(),
      answers: { type: "array", items: { type: "number" }, minItems: 1 },
      set: { type: "boolean" },
      tolerance: { type: "number", minimum: 0 },
      unit: { type: "string" },
    },
    required: ["question", "answers"],
  },
  short: { type: "object", properties: { question: str(), rubric: strList(1, 6), modelAnswer: str() }, required: ["question", "rubric", "modelAnswer"] },
  label: {
    type: "object",
    properties: {
      image: str(),
      boxes: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          properties: { x: frac, y: frac, w: frac, h: frac, answer: str(), variants: strList(), statId: { type: "string" } },
          required: ["x", "y", "w", "h", "answer"],
        },
      },
      choices: strList(),
    },
    required: ["image", "boxes"],
  },
  explain: { type: "object", properties: { title: str(), markdown: str(20) }, required: ["title", "markdown"] },
  podcast: {
    type: "object",
    properties: {
      title: str(),
      points: { type: "array", minItems: 2, maxItems: 4, items: { type: "object", properties: { text: str(), turn: { type: "integer", minimum: 0 } }, required: ["text", "turn"] } },
      turns: { type: "array", minItems: 2, items: { type: "object", properties: { speaker: { type: "integer", minimum: 0, maximum: 1 }, text: str() }, required: ["speaker", "text"] } },
      audio: str(),
      durationMs: { type: "number", minimum: 1 },
      timing: { type: "array", items: { type: "array", items: { type: "number", minimum: 0 } } },
    },
    required: ["title", "points", "turns", "audio", "durationMs", "timing"],
  },
  html: { type: "object", properties: { html: { type: "string" }, file: { type: "string" } } },
  calc: {
    type: "object",
    properties: {
      question: str(),
      steps: {
        type: "array",
        minItems: 1,
        maxItems: 12,
        items: { type: "object", properties: { text: str(), points: { type: "number", minimum: 0 }, statIds: strList() }, required: ["text"] },
      },
      final: {
        type: "array",
        minItems: 1,
        maxItems: 6,
        items: {
          type: "object",
          properties: { label: str(), value: { type: "number" }, expr: str(), tolerance: { type: "number", minimum: 0 }, unit: { type: "string" }, set: { type: "string" } },
          required: ["label"],
        },
      },
      traps: strList(),
      hints: strList(0, 3),
      family: { type: "string" },
      checks: { type: "array", items: { anyOf: calcCheckSchemas() } },
      variable: { type: "string", pattern: "^[a-zA-Z](_[a-zA-Z0-9]+)?$" },
    },
    required: ["question", "steps", "final"],
  },
};

/** One schema per check kind (model/task.ts CalcCheck); the numbers are checked by core/calc/check.ts. */
function calcCheckSchemas(): JsonSchema[] {
  const idx: JsonSchema = { type: "integer", minimum: 0 };
  const kind = (k: string, props: Record<string, JsonSchema>, required: string[]): JsonSchema => ({
    type: "object",
    properties: { kind: { const: k }, ...props },
    required: ["kind", ...required],
  });
  return [
    kind("value", { expr: str(), final: idx, value: { type: "number" } }, ["expr"]),
    kind("root", { f: str(), final: { type: "array", items: idx, minItems: 1 } }, ["f", "final"]),
    kind("solve", { lhs: str(), rhs: str(), final: { type: "array", items: idx, minItems: 1 } }, ["lhs", "rhs", "final"]),
    kind("derivative", { f: str(), df: str(), final: idx }, ["f"]),
    kind("antiderivative", { f: str(), F: str(), final: idx }, ["f"]),
    kind("integral", { f: str(), a: str(), b: str(), final: idx, value: { type: "number" } }, ["f", "a", "b"]),
    kind("limit", { f: str(), at: str(), final: idx, value: { type: "number" }, diverges: { enum: ["+inf", "-inf"] }, side: { enum: ["left", "right"] } }, ["f", "at"]),
    kind("equal", { a: str(), b: str(), final: idx }, ["a"]),
  ];
}

const dupes = (xs: readonly string[]): string[] => {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const x of xs) {
    const n = normalizeAnswer(x);
    if (seen.has(n)) out.add(x);
    seen.add(n);
  }
  return [...out];
};

/** Gap markers `{{n}}` in a cloze text. */
export function clozeMarkers(text: string): number[] {
  return [...text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
}

/** Sanity rules beyond the schema. Assumes the payload passed the schema. */
function sanity<T extends TaskType>(type: T, payload: TaskPayloads[T]): string[] {
  const errs: string[] = [];
  switch (type) {
    case "mc": {
      const p = payload as TaskPayloads["mc"];
      const correct = new Set(p.correct);
      if (correct.size !== p.correct.length) errs.push("mc: correct has duplicates");
      for (const i of correct) if (i >= p.options.length) errs.push(`mc: correct index ${i} out of range`);
      if (correct.size === p.options.length) errs.push("mc: every option is correct");
      for (const d of dupes(p.options)) errs.push(`mc: duplicate option "${d}"`);
      break;
    }
    case "cloze": {
      const p = payload as TaskPayloads["cloze"];
      const markers = clozeMarkers(p.text);
      p.gaps.forEach((_, i) => {
        const n = markers.filter((m) => m === i).length;
        if (n === 0) errs.push(`cloze: gap {{${i}}} missing in the text`);
        if (n > 1) errs.push(`cloze: gap {{${i}}} appears ${n} times`);
      });
      for (const m of markers) if (m >= p.gaps.length) errs.push(`cloze: marker {{${m}}} has no gap`);
      // The answer must not be readable in the text around the gap.
      const plain = normalizeAnswer(p.text.replace(/\{\{\d+\}\}/g, " "));
      for (const g of p.gaps) {
        const a = normalizeAnswer(g.answer);
        if (a.length >= 4 && new RegExp(`(^|[^a-z0-9])${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(plain)) errs.push(`cloze: answer "${g.answer}" is in the text`);
      }
      break;
    }
    case "match": {
      const p = payload as TaskPayloads["match"];
      for (const d of dupes(p.pairs.map((x) => x.left))) errs.push(`match: duplicate left "${d}"`);
      for (const d of dupes(p.pairs.map((x) => x.right))) errs.push(`match: duplicate right "${d}"`);
      break;
    }
    case "order": {
      const p = payload as TaskPayloads["order"];
      for (const d of dupes(p.steps)) errs.push(`order: duplicate step "${d}"`);
      break;
    }
    case "numeric": {
      const p = payload as TaskPayloads["numeric"];
      if (p.answers.some((a) => !Number.isFinite(a))) errs.push("numeric: answer is not a finite number");
      if (p.tolerance !== undefined && !(p.tolerance >= 0)) errs.push("numeric: tolerance < 0");
      if (!p.set && p.answers.length > 1) errs.push("numeric: several answers need set: true");
      break;
    }
    case "label": {
      const p = payload as TaskPayloads["label"];
      p.boxes.forEach((b, i) => {
        if (b.x + b.w > 1.0001 || b.y + b.h > 1.0001) errs.push(`label: box ${i} leaves the image`);
        if (b.w <= 0 || b.h <= 0) errs.push(`label: box ${i} is empty`);
      });
      if (p.choices) {
        const bank = new Set(p.choices.map((c) => normalizeAnswer(c)));
        for (const b of p.boxes) if (![b.answer, ...(b.variants ?? [])].some((a) => bank.has(normalizeAnswer(a)))) errs.push(`label: "${b.answer}" is not in the word bank`);
      }
      break;
    }
    case "short": {
      const p = payload as TaskPayloads["short"];
      for (const d of dupes(p.rubric)) errs.push(`short: duplicate rubric point "${d}"`);
      break;
    }
    case "html": {
      const p = payload as TaskPayloads["html"];
      if (!p.html === !p.file) errs.push("html: exactly one of html / file");
      break;
    }
    case "podcast": {
      const p = payload as TaskPayloads["podcast"];
      if (p.timing.length !== p.turns.length) errs.push("podcast: timing and turns differ in length");
      p.turns.forEach((t, i) => {
        const starts = p.timing[i];
        if (starts && starts.length !== spokenWords(t.text).length) errs.push(`podcast: turn ${i} has ${starts.length} timings for ${spokenWords(t.text).length} words`);
      });
      for (const pt of p.points) if (pt.turn >= p.turns.length) errs.push(`podcast: point on turn ${pt.turn} out of range`);
      break;
    }
    case "calc": {
      const p = payload as TaskPayloads["calc"];
      p.final.forEach((f, i) => {
        if ((f.value === undefined) === (f.expr === undefined)) errs.push(`calc: final ${i} needs exactly one of value / expr`);
      });
      if (errs.length) break;
      for (const issue of verifyCalc(p)) errs.push(`calc: ${issue.check === null ? "" : `check ${issue.check} `}${issue.message}`);
      break;
    }
    case "flashcard":
    case "explain":
      break;
  }
  return errs;
}

/** Problems with a payload (schema first, then the sanity rules); empty = fine. */
export function validatePayload(type: TaskType, payload: unknown): string[] {
  const schema = PAYLOAD_SCHEMAS[type];
  if (!schema) return [`unknown task type "${type}"`];
  const errs = validateSchema(schema, payload);
  if (errs.length) return errs.map((e) => `${type}: ${e}`);
  return sanity(type, payload as TaskPayloads[typeof type]);
}

/** Problems with a whole task record (id, type, level, statIds, estSeconds, payload). */
export function validateTask(t: unknown): string[] {
  if (!t || typeof t !== "object") return ["task is not an object"];
  const task = t as Partial<Task> & Record<string, unknown>;
  const errs: string[] = [];
  if (typeof task.id !== "string" || !task.id) errs.push("id missing");
  if (!TASK_TYPES.includes(task.type as TaskType)) return [...errs, `unknown type "${String(task.type)}"`];
  if (task.level !== 0 && task.level !== 1 && task.level !== 2) errs.push("level must be 0, 1 or 2");
  if (!Array.isArray(task.statIds) || task.statIds.some((s) => typeof s !== "string")) errs.push("statIds must be a string list");
  if (typeof task.estSeconds !== "number" || !(task.estSeconds > 0)) errs.push("estSeconds must be > 0");
  const payloadErrs = validatePayload(task.type as TaskType, task.payload);
  // A calc step's own stats must be stats of the task (they become its part scores).
  if (task.type === "calc" && !payloadErrs.length && Array.isArray(task.statIds)) {
    const own = new Set(task.statIds);
    (task.payload as TaskPayloads["calc"]).steps.forEach((s, i) => {
      for (const id of s.statIds ?? []) if (!own.has(id)) errs.push(`calc: step ${i} names stat ${id}, which the task does not have`);
    });
  }
  return [...errs, ...payloadErrs];
}
