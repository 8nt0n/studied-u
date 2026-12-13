// Helpers of the calc task screen (CalcTask.svelte): the LaTeX key bar, the line preview of the working and the
// texts around the grade. Pure, tested in calc.test.ts.

import type { CalcCap, StepVerdict } from "../../core/calc/grade";

export interface CalcKey {
  label: string;
  /** Inserted at the cursor; "‸" marks where the cursor goes (end if absent). */
  insert: string;
  title: string;
}

/** The key bar (plan §15.6): fraction, root, power, index, ·, ±, ⇒, ∞, lim, f′, brackets … */
export const CALC_KEYS: CalcKey[] = [
  { label: "a/b", insert: "\\frac{‸}{}", title: "Fraction" },
  { label: "√", insert: "\\sqrt{‸}", title: "Square root" },
  { label: "ⁿ√", insert: "\\sqrt[‸]{}", title: "n-th root" },
  { label: "xⁿ", insert: "^{‸}", title: "Power" },
  { label: "x₁", insert: "_{‸}", title: "Index" },
  { label: "( )", insert: "(‸)", title: "Brackets" },
  { label: "·", insert: " \\cdot ", title: "Times" },
  { label: "±", insert: "\\pm ", title: "Plus-minus" },
  { label: "⇒", insert: " \\Rightarrow ", title: "Implies" },
  { label: "≈", insert: " \\approx ", title: "Approximately" },
  { label: "≠", insert: " \\neq ", title: "Not equal" },
  { label: "π", insert: "\\pi", title: "Pi" },
  { label: "∞", insert: "\\infty", title: "Infinity" },
  { label: "lim", insert: "\\lim_{x \\to ‸}", title: "Limit" },
  { label: "∫", insert: "\\int_{‸}^{} \\, dx", title: "Integral" },
  { label: "f′", insert: "f'(x)", title: "Derivative" },
];

/** Text after inserting a key over the selection [start, end), and where the cursor goes. */
export function insertKey(value: string, start: number, end: number, key: Pick<CalcKey, "insert">): { value: string; caret: number } {
  const at = key.insert.indexOf("‸");
  const text = key.insert.replace("‸", "");
  return { value: value.slice(0, start) + text + value.slice(end), caret: start + (at >= 0 ? at : text.length) };
}

/** Words of 4+ letters that are not LaTeX commands: a line with one is text, not a formula. */
const WORD = /(?:^|[^\\a-zA-Z])[A-Za-zÄÖÜäöüß]{4,}/; // no lookbehind: iOS before 16.4 can't parse one

/** Looks like a formula: has math characters and no real words. */
export function looksLikeMath(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  if (!/[=+\-*/^_\\0-9()<>]/.test(t)) return false;
  return !WORD.test(t.replace(/\\[a-zA-Z]+/g, " "));
}

/**
 * One line of the working for the preview (RichText input): kept when it has its own $…$, wrapped in $…$ when it is
 * a formula, "Text: formula" split at the colon, else plain text.
 */
export function previewLine(line: string): string {
  if (line.includes("$")) return line;
  if (looksLikeMath(line)) return `$${line.trim()}$`;
  const i = line.lastIndexOf(":");
  if (i > 0 && looksLikeMath(line.slice(i + 1))) return `${line.slice(0, i + 1)} $${line.slice(i + 1).trim()}$`;
  return line;
}

/** Text with the first mistake marked (the range from core/calc/grade.ts findExcerpt). */
export function markedSegments(text: string, range: { start: number; end: number } | null): { text: string; mark: boolean }[] {
  if (!range || range.start >= range.end) return [{ text, mark: false }];
  return [
    { text: text.slice(0, range.start), mark: false },
    { text: text.slice(range.start, range.end), mark: true },
    { text: text.slice(range.end), mark: false },
  ].filter((s) => s.text);
}

export const STEP_MARK: Record<StepVerdict, string> = { ok: "✓", other: "↻", wrong: "✗", missing: "–" };
export const STEP_TEXT: Record<StepVerdict, string> = { ok: "right", other: "right, other way", wrong: "mistake", missing: "missing" };

/** Why the score is capped, one short line each. */
export function capNotes(caps: readonly CalcCap[], hints: number): string[] {
  const out: string[] = [];
  if (caps.includes("noWorking")) out.push("No working: a right result alone is worth 50 %.");
  if (caps.includes("final")) out.push("Result wrong: at most 60 %.");
  if (caps.includes("hints")) out.push(`${hints} hint${hints === 1 ? "" : "s"} used: at most ${Math.max(0, 100 - 25 * hints)} %.`);
  return out;
}

/** Why the self-rating buttons stop early (offline). */
export function maxButtonNote(hints: number, wrongField: boolean): string {
  const why = [hints > 0 ? `${hints} hint${hints === 1 ? "" : "s"}` : "", wrongField ? "a wrong result" : ""].filter(Boolean).join(" and ");
  return why ? `With ${why}, the best rating is capped.` : "";
}
