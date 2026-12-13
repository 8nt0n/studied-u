// <data>/Skills.md (plan §7.3): skill weaknesses no note teaches, so that every stat has an anchor. Anchor-only note:
// scanned for anchors, never extracted. One "## <subject>" section per subject, one list item per skill.

import { normalizeAnswer } from "../tasks/text";

export const SKILLS_NOTE = "Skills.md";

const FILLER = new Set("kann koennen sicher richtig immer beim dabei auch eine einen einem einer der die das den dem des und oder mit von zur zum auf bei ohne nicht alle alles".split(" "));
const skillWords = (text: string) => new Set(normalizeAnswer(text).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !FILLER.has(w)).map((w) => w.slice(0, 6)));

/** The same weakness in other words: same text, or nearly the same content words (the model rewords its skills). */
export function sameSkill(a: string, b: string): boolean {
  if (normalizeAnswer(a) === normalizeAnswer(b)) return true;
  const x = skillWords(a);
  const y = skillWords(b);
  if (x.size < 2 || y.size < 2) return false;
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both) >= 0.75;
}

const HEADER = "# Skills\n\nSchwächen aus Klausuren, die in keiner Notiz stehen. Studied.u schreibt sie hierher.\n";

export function addSkillLines(text: string, subjectName: string, lines: readonly { text: string; anchor: string }[]): string {
  const add = lines.map((l) => `- ${l.text.replace(/\s+/g, " ").trim()} ^${l.anchor}`);
  const base = text.trim() ? text.replace(/\s*$/, "") : HEADER.trim();
  const all = base.split("\n");
  const head = all.findIndex((l) => l.trim() === `## ${subjectName}`);
  if (head < 0) return `${base}\n\n## ${subjectName}\n\n${add.join("\n")}\n`;
  let end = all.findIndex((l, i) => i > head && /^#{1,2} /.test(l));
  if (end < 0) end = all.length;
  while (end > head + 1 && !all[end - 1]!.trim()) end--;
  all.splice(end, 0, ...add);
  return `${all.join("\n").replace(/\s*$/, "")}\n`;
}
