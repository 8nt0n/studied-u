/**
 * Pure edits behind the Settings page (plan §8.6): subject rename/hide, Lernbereich exclusions, trigger words,
 * daily numbers. Every function returns a new SharedSettings; saving is the caller's job.
 */

import { normalizeSharedSettings, type SharedSettings } from "./model/settings";
import { detectSubjects } from "./subjects";
import type { Lang } from "./i18n";

export interface SettingsArea {
  id: string;
  name: string;
  folder: string;
  excluded: boolean;
}

export interface SettingsSubject {
  id: string;
  /** Display name (override or folder name). */
  name: string;
  /** Folder name without emoji, shown as the placeholder when renaming. */
  folderName: string;
  emoji?: string;
  folder: string;
  hidden: boolean;
  /** The subject's own AI language, null = the app's. */
  language: Lang | null;
  areas: SettingsArea[];
}

const trimSlashes = (s: string) => s.replace(/^\/+|\/+$/g, "");

/**
 * Subjects with ALL their Lernbereiche, including excluded ones (flagged), so the page can switch them back on.
 * detectSubjects drops excluded areas, so it runs once without the area-level exclusions.
 */
export function subjectsForSettings(paths: readonly string[], s: SharedSettings, dataFolder?: string): SettingsSubject[] {
  const excluded = new Set(s.excludedFolders.map(trimSlashes));
  const idx = detectSubjects(paths, { ...s, excludedFolders: s.excludedFolders.filter((f) => !isAreaFolder(s, f)) }, dataFolder ? { dataFolder } : {});
  return idx.subjects.map((subj) => {
    const out: SettingsSubject = {
      id: subj.id,
      name: subj.name,
      folderName: subj.folder.split("/").pop()!.replace(subj.emoji ?? "", "").trim(),
      folder: subj.folder,
      hidden: subj.hidden,
      language: s.subjects[subj.id]?.language ?? null,
      areas: subj.areas.map((a) => ({ id: a.id, name: a.name, folder: a.folder, excluded: excluded.has(a.folder) })),
    };
    if (subj.emoji) out.emoji = subj.emoji;
    return out;
  });
}

/** An exclusion that names exactly one Lernbereich folder (`<root>/<subject>/<area>`). */
export function isAreaFolder(s: Pick<SharedSettings, "subjectsRoot">, folder: string): boolean {
  const root = trimSlashes(s.subjectsRoot);
  const f = trimSlashes(folder);
  return !f.startsWith("**/") && f.startsWith(root + "/") && f.slice(root.length + 1).split("/").length === 2;
}

export function renameSubject(s: SharedSettings, id: string, name: string): SharedSettings {
  const subjects = { ...s.subjects };
  const o = { ...subjects[id] };
  const n = name.trim();
  if (n) o.name = n;
  else delete o.name;
  if (Object.keys(o).length) subjects[id] = o;
  else delete subjects[id];
  return { ...s, subjects };
}

export function setSubjectHidden(s: SharedSettings, id: string, hidden: boolean): SharedSettings {
  const subjects = { ...s.subjects };
  const o = { ...subjects[id] };
  if (hidden) o.hidden = true;
  else delete o.hidden;
  if (Object.keys(o).length) subjects[id] = o;
  else delete subjects[id];
  return { ...s, subjects };
}

export function setSubjectLanguage(s: SharedSettings, id: string, language: Lang | null): SharedSettings {
  const subjects = { ...s.subjects };
  const o = { ...subjects[id] };
  if (language) o.language = language;
  else delete o.language;
  if (Object.keys(o).length) subjects[id] = o;
  else delete subjects[id];
  return { ...s, subjects };
}

export function setFolderExcluded(s: SharedSettings, folder: string, excluded: boolean): SharedSettings {
  const f = trimSlashes(folder);
  const rest = s.excludedFolders.filter((x) => trimSlashes(x) !== f);
  return { ...s, excludedFolders: excluded ? [...rest, f] : rest };
}

/** Comma- or line-separated list → words (trimmed, no empties, no duplicates, order kept). */
export function parseWordList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\n,]/)) {
    const w = raw.trim();
    if (w && !seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
  }
  return out;
}

export type DailyPatch = Partial<Pick<SharedSettings, "dailyMinutes" | "subjectsPerDaily" | "newStatsPerDay" | "dayStart">>;

/** Applies a patch and clamps/validates it like loading does (normalizeSharedSettings); a bad day start is dropped. */
export function patchShared(s: SharedSettings, patch: DailyPatch & Partial<Pick<SharedSettings, "triggerWords">>): SharedSettings {
  const next = { ...s, ...patch };
  if (patch.dayStart !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(patch.dayStart)) next.dayStart = s.dayStart;
  return normalizeSharedSettings(next);
}

/** "YYYY-MM" of a date in UTC (the log files are per UTC month). */
export function utcMonth(d: Date): string {
  return d.toISOString().slice(0, 7);
}
