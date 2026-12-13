/**
 * Trigger words (plan §9.3): a request whose input contains one goes to Gemini only.
 * Matching is case-insensitive and by word stem: an entry matches at the start of a word and the word may continue
 * ("Uigur" → "Uiguren", "uigurisch"; "Mao" → "Maoismus"). An entry in double quotes matches the whole word only
 * ("\"Mao\""). A trailing "…" / "..." / "*" is ignored. Spaces and hyphens inside an entry match any run of
 * spaces/hyphens ("Hong Kong" → "Hong-Kong"). Entries with CJK characters match anywhere.
 */

export interface TriggerMatcher {
  /** The first matching entry (as written in the list), or null. */
  find(text: string): string | null;
  /** All matching entries. */
  findAll(text: string): string[];
}

const CJK = /[぀-ヿ㐀-鿿豈-﫿]/u;
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function compileEntry(raw: string): RegExp | null {
  let w = raw.trim();
  let whole = false;
  if (w.length > 2 && /^["„“].*["“”]$/u.test(w)) {
    whole = true;
    w = w.slice(1, -1).trim();
  }
  w = w.replace(/(…|\.\.\.|\*)$/u, "").trim();
  if (!w) return null;
  const body = w.split(/[\s-]+/u).map(escape).join("[\\s\\-]+");
  if (CJK.test(w)) return new RegExp(body, "iu");
  const end = whole ? "(?![\\p{L}\\p{N}])" : "";
  // "Not after a letter or digit" without a lookbehind (iOS before 16.4 can't parse one); only .test() uses this.
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${body}${end}`, "iu");
}

export function compileTriggers(words: readonly string[]): TriggerMatcher {
  const entries = words.map((w) => ({ w, re: compileEntry(w) })).filter((e): e is { w: string; re: RegExp } => !!e.re);
  return {
    find: (text) => entries.find((e) => e.re.test(text))?.w ?? null,
    findAll: (text) => entries.filter((e) => e.re.test(text)).map((e) => e.w),
  };
}
