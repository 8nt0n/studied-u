// Label quizzes (`<Subject>/quizzes/<Name>/index.html` + `main.png`) → `label` tasks (plan §4.3 point 2). Pure.
// The quiz page keeps its boxes in a JS array:
//   const terms = [ { name: "Okular", top: "2%", left: "42%", width: "16%", height: "5%" }, … ];
// Positions are % of the image; LabelPayload wants fractions 0–1. The image stays a vault path; it is inlined as a
// data URL at render time (spike 5).

import type { Task, TaskPayloads } from "../model/task";
import { hashText } from "../scan/hash";

export interface QuizTerm {
  name: string;
  /** Percent of the image size. */
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ParsedQuiz {
  /** <title> without the " Quiz - …" suffix, e.g. "Mikroskop". */
  title: string;
  /** `src` of the quiz image as written in the page (relative to the quiz folder), default "main.png". */
  image: string;
  terms: QuizTerm[];
}

const num = (v: string | undefined): number => {
  const n = Number.parseFloat((v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : Number.NaN;
};

/** Reads the `terms` array. Keys may come in any order and with either quote style; bad entries are skipped. */
export function parseQuizTerms(html: string): QuizTerm[] {
  const start = /\b(?:const|let|var)\s+terms\s*=\s*\[/.exec(html);
  if (!start) return [];
  const from = start.index + start[0].length;
  const end = html.indexOf("];", from);
  const body = html.slice(from, end < 0 ? undefined : end);
  const out: QuizTerm[] = [];
  for (const obj of body.matchAll(/\{([^{}]*)\}/g)) {
    const fields: Record<string, string> = {};
    for (const kv of obj[1]!.matchAll(/["']?(\w+)["']?\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([-\d.]+))/g)) {
      fields[kv[1]!] = (kv[2] ?? kv[3] ?? kv[4] ?? "").replace(/\\(.)/g, "$1");
    }
    const term = { name: (fields.name ?? "").trim(), top: num(fields.top), left: num(fields.left), width: num(fields.width), height: num(fields.height) };
    if (term.name && [term.top, term.left, term.width, term.height].every(Number.isFinite)) out.push(term);
  }
  return out;
}

export function parseQuizHtml(html: string): ParsedQuiz {
  const title = (/<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? "").replace(/\s*Quiz\b.*$/i, "").trim();
  const image = /<img[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(html)?.[1] ?? "main.png";
  return { title, image, terms: parseQuizTerms(html) };
}

const round = (x: number) => Math.round(x * 10000) / 10000;

/**
 * @param indexPath vault path of the quiz page, e.g. "Fächer/🧬 Biologie/quizzes/Mikroskop/index.html"
 */
export function quizToLabelPayload(indexPath: string, html: string): TaskPayloads["label"] & { title: string } {
  const quiz = parseQuizHtml(html);
  const folder = indexPath.slice(0, indexPath.lastIndexOf("/"));
  const image = quiz.image.startsWith("/") ? quiz.image.slice(1) : `${folder}/${quiz.image}`;
  const name = folder.slice(folder.lastIndexOf("/") + 1);
  return {
    title: quiz.title || name,
    image,
    boxes: quiz.terms.map((t) => ({ x: round(t.left / 100), y: round(t.top / 100), w: round(t.width / 100), h: round(t.height / 100), answer: t.name })),
    choices: quiz.terms.map((t) => t.name),
  };
}

export const QUIZ_SECONDS_PER_BOX = 6;

/** One `label` task per quiz (source "quiz", not linked to stats yet). The id is stable per quiz path. */
export function quizToLabelTask(indexPath: string, html: string, created?: string): Task & { type: "label" } {
  const { title: _title, ...payload } = quizToLabelPayload(indexPath, html);
  const task: Task & { type: "label" } = {
    id: `quiz-${hashText(indexPath)}`,
    type: "label",
    statIds: [],
    level: 1,
    estSeconds: Math.max(30, payload.boxes.length * QUIZ_SECONDS_PER_BOX),
    payload,
    source: "quiz",
    origin: { file: indexPath },
  };
  if (created) task.created = created;
  return task;
}

/** True for a vault path like "<…>/quizzes/<Name>/index.html". */
export function isQuizIndexPath(path: string): boolean {
  return /(?:^|\/)quizzes\/[^/]+\/index\.html$/.test(path);
}
