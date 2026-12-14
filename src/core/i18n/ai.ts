// Which language the AI writes in (Settings › Language, Settings › Subjects). The prompts were written for German
// notes; for another language systemIn() adds an override, for German they stay exactly as they were.

import type { SharedSettings } from "../model/settings";
import { detectLang } from "./detect";
import { getLang, LANG_INFO, type Lang } from "./index";

let subjectLangs: Readonly<Record<string, Lang>> = {};

/** The subjects' own AI languages, from the shared settings (called when they load or change). */
export function setSubjectLangs(subjects: SharedSettings["subjects"]): void {
  const next: Record<string, Lang> = {};
  for (const [id, o] of Object.entries(subjects)) if (o.language) next[id] = o.language;
  subjectLangs = next;
}

/** Feedback, chat answers, lessons, podcasts, labels: the subject's own language, else the app's. */
export function answerLang(subjectId?: string | null): Lang {
  return (subjectId ? subjectLangs[subjectId] : undefined) ?? getLang();
}

/**
 * Stats and tasks made from notes: the subject's own language, else the language of the notes (so tasks keep the
 * teacher's terms), else the app's.
 */
export function contentLang(subjectId: string | null | undefined, notes: string): Lang {
  return (subjectId ? subjectLangs[subjectId] : undefined) ?? detectLang(notes) ?? getLang();
}

/** The language's English name for a prompt ("German", "Simplified Chinese"). */
export function langName(lang: Lang): string {
  return LANG_INFO[lang].english;
}

/** A system prompt for `lang`: unchanged for German, else with a language override at the end. */
export function systemIn(system: string, lang: Lang): string {
  if (lang === "de") return system;
  const name = langName(lang);
  return `${system}\n\nLanguage: these instructions were written for German notes and give German examples. Write every text in ${name} instead (stats, tasks, feedback, explanations, labels, names, the podcast), in the same style, addressing the student informally. This overrides every other language rule above.`;
}
