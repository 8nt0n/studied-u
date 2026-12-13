// Answer normalization for the deterministic graders (cloze, label): case, umlaut spellings, whitespace, punctuation.

import { decodeEntities } from "./markup";

/** "Ä" → "ae", "ß" → "ss" … so "Fluessigkeit", "Flüssigkeit" and "FLÜSSIGKEIT" compare equal. */
const UMLAUTS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss", Ä: "Ae", Ö: "Oe", Ü: "Ue", ẞ: "SS" };

export interface NormalizeOptions {
  caseSensitive?: boolean;
}

/**
 * Normalizes a typed answer: HTML entities decoded (an AI answer "Molek&uuml;l"), NFC, umlauts → ae/oe/ue/ss, typographic quotes/dashes → ASCII, whitespace collapsed,
 * leading/trailing punctuation dropped, lower case unless `caseSensitive` (the umlaut mapping keeps the case).
 */
export function normalizeAnswer(s: string, o: NormalizeOptions = {}): string {
  let t = decodeEntities(s).normalize("NFC").replace(/[äöüßÄÖÜẞ]/g, (c) => UMLAUTS[c] ?? c);
  t = t
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s.,;:!?"'()]+|[\s.,;:!?"'()]+$/g, "");
  return o.caseSensitive ? t : t.toLowerCase();
}

/** Levenshtein distance, capped: returns `max + 1` as soon as the distance is larger than `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

export interface TextMatch {
  correct: boolean;
  /** Wrong, but one typo away (answers of ≥ 5 chars): the UI may ask the AI or accept on a tap (§4.1 "near misses"). */
  near: boolean;
}

/** Compares a typed answer with the expected answer and its accepted variants. */
export function matchText(given: string, accepted: readonly string[], o: NormalizeOptions = {}): TextMatch {
  const g = normalizeAnswer(given, o);
  if (!g) return { correct: false, near: false };
  const targets = accepted.map((a) => normalizeAnswer(a, o)).filter((a) => a);
  if (targets.includes(g)) return { correct: true, near: false };
  const near = targets.some((a) => a.length >= 5 && editDistance(g, a, 1) <= 1);
  return { correct: false, near };
}
