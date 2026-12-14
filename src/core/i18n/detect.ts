// Guesses the language of note text from common words (and Han characters for Chinese). Good enough to pick the
// language of tasks made from a note; undefined when the text is too short or mixed to tell.

import type { Lang } from "./index";

const WORDS: Readonly<Record<Exclude<Lang, "zh">, readonly string[]>> = {
  en: ["the", "and", "of", "to", "is", "in", "that", "it", "for", "with", "are", "as", "this", "be", "on", "by", "not", "or", "which", "from", "was", "can", "an", "they"],
  de: ["der", "die", "das", "und", "ist", "nicht", "ein", "eine", "zu", "mit", "den", "von", "sich", "auf", "für", "dem", "des", "im", "werden", "wird", "auch", "bei", "oder", "wenn", "sind", "als"],
  es: ["el", "los", "las", "y", "que", "en", "un", "una", "es", "por", "con", "para", "se", "del", "al", "como", "más", "pero", "su", "lo", "son", "está"],
  fr: ["le", "les", "et", "est", "un", "une", "du", "des", "que", "qui", "dans", "pour", "pas", "sur", "au", "avec", "ce", "il", "elle", "sont", "ne", "aux"],
  it: ["il", "lo", "gli", "di", "che", "è", "un", "una", "per", "con", "non", "del", "della", "sono", "nel", "come", "anche", "alla", "delle", "si", "dei"],
};
const LOOKUP = new Map<string, Exclude<Lang, "zh">[]>();
for (const [lang, words] of Object.entries(WORDS) as [Exclude<Lang, "zh">, readonly string[]][]) {
  for (const w of words) LOOKUP.set(w, [...(LOOKUP.get(w) ?? []), lang]);
}

export function detectLang(text: string): Lang | undefined {
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (letters >= 10 && han / letters > 0.3) return "zh";
  const score: Partial<Record<Lang, number>> = {};
  let hits = 0;
  for (const w of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    const langs = LOOKUP.get(w);
    if (!langs) continue;
    hits++;
    for (const l of langs) score[l] = (score[l] ?? 0) + 1 / langs.length;
  }
  const ranked = (Object.entries(score) as [Lang, number][]).sort((a, b) => b[1] - a[1]);
  if (hits < 5 || !ranked.length) return undefined;
  const [best, second] = ranked;
  return !second || best[1] >= second[1] * 1.5 ? best[0] : undefined;
}
