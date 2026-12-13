// Result fields of a `calc` task (plan §15.6): checked at once and offline, no AI. A field may carry its label and
// unit ("x = 2", "A ≈ 4,67 FE"), the German decimal comma, LaTeX from the key bar (\frac{3}{2}, 2\sqrt{3}) and, for
// term finals, any equivalent form (2(3x^2-2) for 6x^2-4).

import type { CalcFinal } from "../model/task";
import { type Expr, close, evaluate, freeVars, parseExpr, sameFunction, toAscii } from "./expr";

export type FinalState = "ok" | "wrong" | "empty" | "unreadable";

export interface FinalVerdict {
  state: FinalState;
  /** Short German note for the field ("keine Zahl", "andere Variable als x"). */
  note?: string;
}

/** The reference of a final: a number or a term in the task's variable. Null when it is broken. */
export type FinalRef = { kind: "value"; v: number; tolerance?: number } | { kind: "expr"; e: Expr };

export function finalRef(f: CalcFinal): FinalRef | null {
  if (f.value !== undefined) return Number.isFinite(f.value) ? { kind: "value", v: f.value, ...(f.tolerance !== undefined ? { tolerance: f.tolerance } : {}) } : null;
  if (f.expr === undefined) return null;
  const r = parseExpr(f.expr);
  if (!r.ok) return null;
  // A term without variables (sqrt(2), 7/3) is a number: compared like a value, rounded decimals count.
  if (freeVars(r.expr).size === 0) {
    const v = evaluate(r.expr);
    return Number.isFinite(v) ? { kind: "value", v, ...(f.tolerance !== undefined ? { tolerance: f.tolerance } : {}) } : null;
  }
  return { kind: "expr", e: r.expr };
}

/** Text after the last "=" / "≈" ("x = 2" → "2", "f'(x) = 6x^2" → "6x^2"). */
export function stripLabel(s: string): string {
  const i = Math.max(s.lastIndexOf("="), s.lastIndexOf("≈"));
  return i >= 0 ? s.slice(i + 1) : s;
}

/** "1.000" / "12.500,5" (German thousands) → "1000" / "12500,5"; other text unchanged. */
function germanThousands(s: string): string {
  return /^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, "") : s;
}

/** A word at the end that is not part of the math ("12 FE", "5 cm^(2)", "3 m/s"). */
const TRAILING_UNIT = /(\s*)([A-Za-zÄÖÜäöüµ°€][A-Za-zÄÖÜäöüµ°]*)(?:\^\(?-?\d\)?)?(?:\s*\/\s*[A-Za-zÄÖÜäöü]+(?:\^\(?-?\d\)?)?)?\s*$/;

/** The text without a trailing unit word, or null. "2x" and "2 x" (the task's variable) are math, not a unit. */
function withoutUnit(text: string, variable: string): string | null {
  const m = TRAILING_UNIT.exec(text);
  if (!m) return null;
  const [, space, word] = m as unknown as [string, string, string];
  if (word === variable || (!space && word.length < 2)) return null;
  return text.slice(0, m.index).trim();
}

/**
 * The field's text without label and unit, ready for parseExpr. `percent`: the field ended in "%" while the final
 * has no "%" unit, so the number means hundredths ("25 %" for 0.25).
 */
export function fieldText(raw: string, unit?: string): { text: string; percent: boolean } {
  let t = stripLabel(toAscii(raw)).trim();
  for (const u of unit ? [unit, toAscii(unit)] : []) {
    if (u && t.toLowerCase().endsWith(u.toLowerCase())) {
      t = t.slice(0, t.length - u.length).trim();
      break;
    }
  }
  const percent = t.endsWith("%");
  if (percent) t = t.slice(0, -1).trim();
  return { text: germanThousands(t), percent };
}

/** Decimal places of a plain typed number ("1,41" → 2), null for anything else. */
function decimals(t: string): number | null {
  const m = /^[-+]?\d*[.,](\d+)$/.exec(t.trim());
  return m ? m[1]!.length : null;
}

/**
 * A typed number against a reference value: tolerance, exact, or a decimal with ≥ 2 places that is rounded right.
 * `places` = decimal places of what was typed (null when it was not a plain decimal).
 */
export function valueMatches(got: number, ref: { v: number; tolerance?: number }, places: number | null): boolean {
  if (!Number.isFinite(got)) return false;
  if (ref.tolerance !== undefined && ref.tolerance > 0) return Math.abs(got - ref.v) <= ref.tolerance * (1 + 1e-9) + 1e-12;
  if (close(got, ref.v, 1e-9, 1e-12)) return true;
  return places !== null && places >= 2 && Math.abs(got - ref.v) <= 0.5 * 10 ** -places * (1 + 1e-9) + 1e-12;
}

/** One field against one final (no set logic). */
export function checkFinal(f: CalcFinal, typed: string, variable = "x"): FinalVerdict {
  if (!typed.trim()) return { state: "empty" };
  const ref = finalRef(f);
  if (!ref) return { state: "unreadable", note: "Referenz fehlt" };
  const field = fieldText(typed, f.unit);
  let text = field.text;
  let r = parseExpr(text);
  if (ref.kind === "value") {
    // "12 FE", "5 cm²": a unit word left at the end is dropped when the rest is a number.
    const cut = !r.ok || freeVars(r.expr).size > 0 ? withoutUnit(text, variable) : null;
    if (cut) {
      const r2 = parseExpr(cut);
      if (r2.ok && freeVars(r2.expr).size === 0) {
        text = cut;
        r = r2;
      }
    }
    if (!r.ok) return { state: "unreadable", note: "nicht lesbar" };
    if (freeVars(r.expr).size > 0) return { state: "unreadable", note: "keine Zahl" };
    const raw = evaluate(r.expr);
    if (!Number.isFinite(raw)) return { state: "unreadable", note: "nicht definiert" };
    const places = decimals(text);
    const got = field.percent ? raw / 100 : raw;
    return { state: valueMatches(got, ref, places === null ? null : places + (field.percent ? 2 : 0)) ? "ok" : "wrong" };
  }
  if (field.percent) return { state: "unreadable", note: "nicht lesbar" };
  if (!r.ok) return { state: "unreadable", note: "nicht lesbar" };
  const other = [...freeVars(r.expr)].filter((v) => v !== variable);
  if (other.length) return { state: "wrong", note: `andere Variable als ${variable}: ${other.join(", ")}` };
  return { state: sameFunction(r.expr, ref.e) ? "ok" : "wrong" };
}

/**
 * All fields of a task. Finals with the same `set` are matched in any order (the most fields that can be paired
 * up); every other final is compared with its own field.
 */
export function checkFinals(finals: readonly CalcFinal[], typed: readonly string[], variable = "x"): FinalVerdict[] {
  const out: FinalVerdict[] = finals.map((f, i) => checkFinal(f, typed[i] ?? "", variable));
  const sets = new Map<string, number[]>();
  finals.forEach((f, i) => f.set && sets.set(f.set, [...(sets.get(f.set) ?? []), i]));
  for (const idx of sets.values()) {
    if (idx.length < 2) continue;
    // ok[a][b]: field idx[a] matches final idx[b].
    const ok = idx.map((a) => idx.map((b) => (a === b ? out[a]!.state === "ok" : checkFinal(finals[b]!, typed[a] ?? "", variable).state === "ok")));
    const owner: (number | undefined)[] = idx.map(() => undefined);
    const augment = (a: number, seen: boolean[]): boolean => {
      for (let b = 0; b < idx.length; b++) {
        if (!ok[a]![b] || seen[b]) continue;
        seen[b] = true;
        if (owner[b] === undefined || augment(owner[b]!, seen)) {
          owner[b] = a;
          return true;
        }
      }
      return false;
    };
    for (let a = 0; a < idx.length; a++) augment(a, idx.map(() => false));
    const matched = new Set(owner.filter((a): a is number => a !== undefined));
    idx.forEach((field, a) => {
      if (matched.has(a)) out[field] = { state: "ok" };
      else if (out[field]!.state === "ok") out[field] = { state: "wrong", note: "doppelt" };
    });
  }
  return out;
}

/** Summary for grading: did the student fill any field, and is every filled field right? */
export function finalsSummary(v: readonly FinalVerdict[]): { filled: number; wrong: number; empty: number } {
  let filled = 0;
  let wrong = 0;
  let empty = 0;
  for (const x of v) {
    if (x.state === "empty" || x.state === "unreadable") empty++;
    else {
      filled++;
      if (x.state === "wrong") wrong++;
    }
  }
  return { filled, wrong, empty };
}
