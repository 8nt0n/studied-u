// Prompt templates with [bracket] fields (plan §8.1): clicking a card puts its text into the prompt box,
// every "[...]" becomes a field the user tabs or taps through. Plain TS, unit-tested (template.test.ts).

/** One fillable field: the half-open range [start, end) covers the brackets themselves. */
export interface TemplateField {
  start: number;
  end: number;
  /** Text between the brackets, e.g. "subject". */
  label: string;
}

/** A run of prompt text, either plain or one field (used to draw the field highlights). */
export interface TextSegment {
  text: string;
  field: boolean;
}

const FIELD = /\[[^[\]\n]+\]/g;

/** All "[...]" fields in the text, in order. Empty brackets and line breaks inside brackets don't count. */
export function findFields(text: string): TemplateField[] {
  const fields: TemplateField[] = [];
  for (const match of text.matchAll(FIELD)) {
    const start = match.index ?? 0;
    fields.push({ start, end: start + match[0].length, label: match[0].slice(1, -1) });
  }
  return fields;
}

/** The text cut into plain runs and field runs (concatenated, they give the input back). */
export function segmentText(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let pos = 0;
  for (const field of findFields(text)) {
    if (field.start > pos) segments.push({ text: text.slice(pos, field.start), field: false });
    segments.push({ text: text.slice(field.start, field.end), field: true });
    pos = field.end;
  }
  if (pos < text.length) segments.push({ text: text.slice(pos), field: false });
  return segments;
}

/**
 * The field a tap at `caret` lands in (a caret right before "[" or right after "]" counts too),
 * or null. Used to select the whole field on tap, so typing replaces it.
 */
export function fieldAt(fields: readonly TemplateField[], caret: number): TemplateField | null {
  return fields.find((f) => caret >= f.start && caret <= f.end) ?? null;
}

/**
 * The field Tab (or Shift+Tab) should select next, given the current selection. Wraps around.
 * Returns null when there are no fields left (then Tab keeps its normal meaning).
 */
export function nextField(
  fields: readonly TemplateField[],
  selection: { start: number; end: number },
  backwards = false,
): TemplateField | null {
  if (fields.length === 0) return null;
  if (backwards) {
    for (let i = fields.length - 1; i >= 0; i--) {
      if (fields[i]!.end <= selection.start) return fields[i]!;
    }
    return fields[fields.length - 1]!;
  }
  return fields.find((f) => f.start >= selection.end) ?? fields[0]!;
}
