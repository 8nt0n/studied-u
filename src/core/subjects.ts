/**
 * Subjects from the vault's folder structure (plan §8.6): direct children of "Fächer/" are subjects,
 * the next folder level are Lernbereiche. Pure: works on a list of vault paths.
 */

import type { SharedSettings } from "./model/settings";

export interface Lernbereich {
  /** Slug, unique within the subject. */
  id: string;
  /** Display name without leading emoji ("Prozessmodellierung"). */
  name: string;
  /** Folder name as in the vault ("1️⃣ Prozessmodellierung"). */
  folderName: string;
  /** Vault path of the folder. */
  folder: string;
}

export interface Subject {
  /** Stable slug of the folder name without emoji ("informatik-systeme-lk"). */
  id: string;
  /** Display name: settings override, else folder name without the leading emoji. */
  name: string;
  /** Leading emoji of the folder name, if any. */
  emoji?: string;
  /** Vault path of the folder ("Fächer/🧬 Biologie"). */
  folder: string;
  color?: string;
  hidden: boolean;
  areas: Lernbereich[];
}

export type NoteClass =
  | { kind: "subject"; subject: string; area?: string }
  | { kind: "excluded" }
  | { kind: "unassigned" }
  /** Not a Markdown file. */
  | { kind: "other" };

export interface SubjectIndex {
  subjects: Subject[];
  /** Markdown files outside the subject folders that are neither excluded nor assigned, sorted. */
  unassigned: string[];
  classify(path: string): NoteClass;
  byId(id: string): Subject | undefined;
}

export type SubjectSettings = Pick<SharedSettings, "subjectsRoot" | "excludedFolders" | "subjects" | "assignments">;

// Leading emoji: pictographs, flags (regional indicators), keycaps (1️⃣), joiners, variation selectors, skin tones.
const LEADING_EMOJI_RE =
  /^(?:[0-9#*]\uFE0F?\u20E3|[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}]|\u200D|\uFE0F)+/u;

/** "👨‍💻 Informatik Systeme LK" → { emoji: "👨‍💻", name: "Informatik Systeme LK" }. */
export function splitLeadingEmoji(folderName: string): { emoji?: string; name: string } {
  const m = LEADING_EMOJI_RE.exec(folderName);
  if (!m) return { name: folderName.trim() };
  const name = folderName.slice(m[0].length).trim();
  return name ? { emoji: m[0], name } : { name: folderName.trim() };
}

/** "Informatik Systeme LK" → "informatik-systeme-lk"; umlauts become ae/oe/ue, ß → ss. */
export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "x"
  );
}

const inFolder = (path: string, folder: string) => path === folder || path.startsWith(folder + "/");

function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/**
 * @param paths vault file paths (folders are derived from them; pass `folders` too to include empty folders)
 * @param dataFolder the Studied.u data folder, always excluded
 */
export function detectSubjects(
  paths: readonly string[],
  settings: SubjectSettings,
  opts: { folders?: readonly string[]; dataFolder?: string } = {},
): SubjectIndex {
  const root = settings.subjectsRoot.replace(/^\/+|\/+$/g, "");
  const excluded = [...settings.excludedFolders, ...(opts.dataFolder ? [opts.dataFolder] : [])]
    .map((f) => f.replace(/^\/+|\/+$/g, ""))
    .filter(Boolean);
  const anyDepth = excluded.filter((f) => f.startsWith("**/")).map((f) => f.slice(3));
  const prefixes = excluded.filter((f) => !f.startsWith("**/"));
  const isExcluded = (p: string) => {
    const segs = p.split("/");
    // The last segment of a file path is the file name, not a folder.
    const folders = p.toLowerCase().endsWith(".md") ? segs.slice(0, -1) : segs;
    return segs.some((s) => s.startsWith(".")) || prefixes.some((f) => inFolder(p, f)) || folders.some((s) => anyDepth.includes(s));
  };

  // Collect folder names at the subject level and the Lernbereich level.
  const subjectFolders = new Map<string, Set<string>>(); // subject folder name → area folder names
  const addFolder = (folderPath: string) => {
    if (!inFolder(folderPath, root) || folderPath === root || isExcluded(folderPath)) return;
    const rest = folderPath.slice(root.length + 1).split("/");
    const areas = subjectFolders.get(rest[0]) ?? new Set<string>();
    subjectFolders.set(rest[0], areas);
    if (rest.length >= 2 && !isExcluded(`${root}/${rest[0]}/${rest[1]}`)) areas.add(rest[1]);
  };
  for (const f of opts.folders ?? []) addFolder(f);
  for (const p of paths) {
    const i = p.lastIndexOf("/");
    if (i > 0 && !isExcluded(p)) addFolder(p.slice(0, i));
  }

  const takenSubjectIds = new Set<string>();
  const subjects: Subject[] = [...subjectFolders.keys()]
    .sort((a, b) => splitLeadingEmoji(a).name.localeCompare(splitLeadingEmoji(b).name, "de"))
    .map((folderName) => {
      const { emoji, name } = splitLeadingEmoji(folderName);
      const id = uniqueId(slugify(name), takenSubjectIds);
      const o = settings.subjects[id] ?? {};
      const folder = `${root}/${folderName}`;
      const takenAreaIds = new Set<string>();
      const areas = [...subjectFolders.get(folderName)!]
        .sort((a, b) => a.localeCompare(b, "de", { numeric: true }))
        .map((areaFolder) => {
          const areaName = splitLeadingEmoji(areaFolder).name;
          return { id: uniqueId(slugify(areaName), takenAreaIds), name: areaName, folderName: areaFolder, folder: `${folder}/${areaFolder}` };
        });
      const s: Subject = { id, name: o.name?.trim() || name, folder, hidden: o.hidden === true, areas };
      if (emoji) s.emoji = emoji;
      if (o.color) s.color = o.color;
      return s;
    });

  const byFolder = new Map(subjects.map((s) => [s.folder, s]));
  const byId = new Map(subjects.map((s) => [s.id, s]));
  const assignmentKeys = Object.keys(settings.assignments).sort((a, b) => b.length - a.length);

  const classify = (path: string): NoteClass => {
    if (!path.toLowerCase().endsWith(".md")) return { kind: "other" };
    if (isExcluded(path)) return { kind: "excluded" };
    if (inFolder(path, root)) {
      const parts = path.slice(root.length + 1).split("/");
      if (parts.length >= 2) {
        const s = byFolder.get(`${root}/${parts[0]}`);
        if (s) {
          if (s.hidden) return { kind: "excluded" };
          const area = parts.length >= 3 ? s.areas.find((a) => a.folderName === parts[1]) : undefined;
          return area ? { kind: "subject", subject: s.id, area: area.id } : { kind: "subject", subject: s.id };
        }
      }
    }
    const key = assignmentKeys.find((k) => inFolder(path, k.replace(/^\/+|\/+$/g, "")));
    const target = key ? byId.get(settings.assignments[key]) : undefined;
    if (target && !target.hidden) return { kind: "subject", subject: target.id };
    return { kind: "unassigned" };
  };

  const unassigned = paths.filter((p) => classify(p).kind === "unassigned").sort();
  return { subjects, unassigned, classify, byId: (id) => byId.get(id) };
}
