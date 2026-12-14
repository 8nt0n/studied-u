const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}";
const HAS_CJK = new RegExp(`[${CJK}]`, "u");
// A CJK character with the punctuation around it, or a run of anything else (a Latin word inside Chinese text).
const CJK_UNIT = new RegExp(`[^${CJK}\\p{L}\\p{N}]*[${CJK}][^${CJK}\\p{L}\\p{N}]*|[^${CJK}]+`, "gu");

/**
 * The words of a spoken turn, as subtitles show them and the timing counts them (punctuation stays on its word).
 * Chinese has no spaces: there every character is a word.
 */
export function spokenWords(text: string): string[] {
  const out: string[] = [];
  for (const chunk of text.trim().split(/\s+/)) {
    if (!chunk) continue;
    if (HAS_CJK.test(chunk)) out.push(...(chunk.match(CJK_UNIT) ?? []));
    else out.push(chunk);
  }
  return out;
}

/** The gap after a subtitle word: none between two CJK characters, a space otherwise. */
export function wordGap(word: string, next: string | undefined): string {
  return next !== undefined && HAS_CJK.test(word) && HAS_CJK.test(next) ? "" : " ";
}
