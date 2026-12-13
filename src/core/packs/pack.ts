// Quiz packs (plan §15.2–15.3): tasks Claude writes on the PC into <data>/packs/<folder>/pack.json, plus quiz files
// next to it. The main device imports them as bank tasks with stable ids (pack-<hash of pack id + key>), so editing a
// pack updates its tasks and deleting it retires them. Pure: the caller reads the files (core/packs/sync.ts).

import { TASK_TYPES, type Task, type TaskLevel, type TaskType } from "../model/task";
import { assetMime, assetRefs, resolveAsset } from "../html/assets";
import { hashText } from "../scan/hash";
import { joinPath } from "../storage/adapter";
import { validateTask } from "../tasks/validate";

export const PACKS_DIR = "packs";
export const PACK_FILE = "pack.json";
export const PACK_VERSION = 1;

export const PACK_LIMITS = {
  tasks: 200,
  /** One quiz file. */
  htmlBytes: 5 * 1024 * 1024,
  /** The whole pack folder. */
  packBytes: 20 * 1024 * 1024,
  minSeconds: 5,
  maxSeconds: 1800,
} as const;

/** Everything but podcasts (they need generated audio). */
export const PACK_TYPES: readonly TaskType[] = TASK_TYPES.filter((t) => t !== "podcast");

const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg)$/i;
const HTML_RE = /\.html?$/i;

/** One entry of pack.json `tasks`: a normal task without id/source/origin; paths are relative to the pack folder. */
export interface PackTaskEntry {
  /** Stable within the pack ("mc-zellorganellen-1"); the task id is derived from it. */
  key: string;
  type: TaskType;
  level: TaskLevel;
  statIds: string[];
  estSeconds: number;
  payload: unknown;
}

export interface PackFile {
  version: 1;
  /** Slug, unique across packs ("2026-12-03-bio-klausur"). */
  id: string;
  title: string;
  /** Subject id (core/subjects.ts): all tasks go into this subject's bank. */
  subject: string;
  /** The exam's event note: "Events/2026-12-03 Bio Klausur.md" or its id "2026-12-03 Bio Klausur". */
  exam?: string;
  created?: string;
  by?: string;
  tasks: PackTaskEntry[];
}

/** A file of the pack folder (path relative to it). `text` only for .html files. */
export interface PackFileInfo {
  /** Bytes; -1 = unknown. */
  size: number;
  text?: string;
}

export interface PackContext {
  /** Data folder in the vault ("Studied.u"): file paths in payloads become vault paths. */
  dataFolder: string;
  /** Stats that exist: id → subject. */
  stats: ReadonlyMap<string, string | undefined>;
  /** Subject ids (absent: not checked). */
  subjects?: ReadonlySet<string>;
  /** Event ids, i.e. note names without ".md" (absent: not checked). */
  events?: ReadonlySet<string>;
  /** Every file below the pack folder, by path relative to it. */
  files: ReadonlyMap<string, PackFileInfo>;
}

export interface PackReport {
  /** Relative to the data folder: "packs/2026-12-03 Bio Klausur". */
  folder: string;
  id: string | null;
  title: string;
  subject: string | null;
  examId: string | null;
  created: string | null;
  /** Entries in pack.json. */
  entries: number;
  /** Tasks that passed every check (these are imported). */
  valid: number;
  /** Something was skipped: a task, or the whole pack. */
  problems: string[];
  /** Imported anyway. */
  warnings: string[];
  /** The pack as a whole couldn't be read: tasks imported from it earlier are kept as they are. */
  broken: boolean;
}

export interface ParsedPack {
  report: PackReport;
  tasks: Task[];
}

export function packTaskId(packId: string, key: string): string {
  return `pack-${hashText(`${packId}\n${key}`)}`;
}

/** "Events/2026-12-03 Bio Klausur.md" or "2026-12-03 Bio Klausur" → "2026-12-03 Bio Klausur". */
export function examIdOf(exam: string): string {
  const name = exam.replace(/\\/g, "/").split("/").pop() ?? exam;
  return name.replace(/\.md$/i, "").trim();
}

/** "packs/2026-12-03 Bio Klausur" → "Bio Klausur" (the folder name without its date). */
export function packTitleOf(folder: string): string {
  const name = folder.split("/").pop() ?? folder;
  return name.replace(/^\d{4}-\d{2}-\d{2}\s+/, "") || name;
}

/**
 * A path inside the pack folder, normalized; null for absolute paths, URLs, "..", and segments starting with "." or
 * "_" (Remotely Save never syncs those, so the tablet would not get the file).
 */
export function packRelPath(p: unknown): string | null {
  if (typeof p !== "string" || !p.trim()) return null;
  const s = p.trim().replace(/\\/g, "/");
  if (s.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(s)) return null;
  const parts = s.split("/").filter((x) => x.length && x !== ".");
  if (!parts.length || parts.some((x) => x === ".." || x.startsWith(".") || x.startsWith("_"))) return null;
  return parts.join("/");
}

/** Anything in a quiz that would load from or talk to the internet (the sandbox only stops same-origin access). */
const NETWORK_RES = [
  /\b(?:src|href|action|poster|srcset|data|background)\s*=\s*["']?\s*(?:https?:)?\/\//i,
  /url\(\s*["']?\s*(?:https?:)?\/\//i,
  /@import\s/i,
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bEventSource\b/,
  /\bsendBeacon\b/,
  /\bimport\s*\(/,
];

/** First network use found in a quiz, or null. */
export function networkUse(html: string): string | null {
  for (const re of NETWORK_RES) {
    const m = re.exec(html);
    if (m) return m[0].trim().slice(0, 40);
  }
  return null;
}

type Problem = (msg: string) => void;

/** The payload with pack-relative paths turned into vault paths; null after reporting a problem. */
function packPayload(type: TaskType, payload: unknown, folder: string, ctx: PackContext, problem: Problem): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    problem("payload must be an object");
    return null;
  }
  const p = { ...(payload as Record<string, unknown>) };
  const file = (rel: unknown, what: string, ext: RegExp): { path: string; info: PackFileInfo } | null => {
    const path = packRelPath(rel);
    if (!path) {
      problem(`${what} must be a path inside the pack folder (no "..", no leading "." or "_")`);
      return null;
    }
    if (!ext.test(path)) {
      problem(`${what} "${path}" has the wrong file type`);
      return null;
    }
    const info = ctx.files.get(path);
    if (!info) {
      problem(`${what} "${path}" is not in the pack folder`);
      return null;
    }
    return { path, info };
  };
  const vaultPath = (rel: string) => joinPath(ctx.dataFolder, folder, rel);
  if (type === "label") {
    const f = file(p.image, "image", IMAGE_RE);
    if (!f) return null;
    p.image = vaultPath(f.path);
  }
  if (type === "html") {
    const fail = (msg: string) => {
      problem(msg);
      return null;
    };
    if (typeof p.html === "string") {
      if (p.html.length > PACK_LIMITS.htmlBytes) return fail("the inline quiz is larger than 5 MB");
      const net = networkUse(p.html);
      if (net) return fail(`the quiz uses the internet (${net})`);
      const refs = assetRefs(p.html).filter((r) => assetMime(r));
      if (refs.length) return fail(`the inline quiz uses files (${refs.slice(0, 3).join(", ")}): put it into an .html file next to them`);
    } else if (p.file !== undefined) {
      const f = file(p.file, "file", HTML_RE);
      if (!f) return null;
      if (f.info.size > PACK_LIMITS.htmlBytes) return fail(`"${f.path}" is larger than 5 MB`);
      if (f.info.text === undefined) return fail(`"${f.path}" could not be read`);
      const net = networkUse(f.info.text);
      if (net) return fail(`"${f.path}" uses the internet (${net})`);
      // Its images get inlined from the pack folder (core/html/assets.ts): each one must be there.
      const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
      for (const ref of assetRefs(f.info.text)) {
        if (!assetMime(ref)) continue;
        const at = resolveAsset(dir, ref);
        if (!at) return fail(`"${f.path}" uses "${ref}" outside the pack folder`);
        if (!ctx.files.has(at)) return fail(`"${f.path}" uses "${ref}", which is not in the pack folder`);
      }
      p.file = vaultPath(f.path);
    }
  }
  return p;
}

const uniqueStrings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === "string" && s.length > 0))] : []);

/**
 * Checks a pack and builds its tasks. `text` = pack.json content (null = missing). Problems with a single task skip
 * that task; problems with the pack as a whole mark it `broken` (nothing is imported, nothing retired).
 */
export function parsePack(folder: string, text: string | null, ctx: PackContext): ParsedPack {
  const report: PackReport = {
    folder,
    id: null,
    title: packTitleOf(folder),
    subject: null,
    examId: null,
    created: null,
    entries: 0,
    valid: 0,
    problems: [],
    warnings: [],
    broken: false,
  };
  const broken = (msg: string): ParsedPack => {
    report.problems.push(msg);
    report.broken = true;
    return { report, tasks: [] };
  };
  if (text === null) return broken(`${PACK_FILE} is missing (still syncing?)`);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return broken(`${PACK_FILE} is not valid JSON (${e instanceof Error ? e.message : String(e)})`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return broken(`${PACK_FILE} is not an object`);
  const pack = raw as Partial<PackFile> & Record<string, unknown>;
  if (pack.version !== PACK_VERSION) return broken(`version ${String(pack.version)} is not supported (this plugin reads version ${PACK_VERSION}: update it)`);
  if (typeof pack.id !== "string" || !PACK_ID_RE.test(pack.id)) return broken(`id must be a lower-case slug like "2026-12-03-bio-klausur"`);
  report.id = pack.id;
  if (typeof pack.title === "string" && pack.title.trim()) report.title = pack.title.trim();
  else report.warnings.push("title missing: the folder name is used");
  if (typeof pack.subject !== "string" || !pack.subject) return broken("subject missing");
  if (ctx.subjects && !ctx.subjects.has(pack.subject)) return broken(`unknown subject "${pack.subject}"`);
  report.subject = pack.subject;
  if (pack.exam !== undefined) {
    const id = typeof pack.exam === "string" ? examIdOf(pack.exam) : "";
    if (!id) report.warnings.push("exam must be the path or name of the exam's event note");
    else {
      report.examId = id;
      if (ctx.events && !ctx.events.has(id)) report.warnings.push(`exam "${id}" is not in the calendar`);
    }
  }
  if (typeof pack.created === "string") report.created = pack.created;
  if (!Array.isArray(pack.tasks)) return broken("tasks must be a list");
  report.entries = pack.tasks.length;
  if (pack.tasks.length > PACK_LIMITS.tasks) return broken(`more than ${PACK_LIMITS.tasks} tasks`);
  let bytes = 0;
  for (const f of ctx.files.values()) if (f.size > 0) bytes += f.size;
  if (bytes > PACK_LIMITS.packBytes) return broken(`the pack folder is larger than ${PACK_LIMITS.packBytes / 1024 / 1024} MB`);

  const keys = new Set<string>();
  const tasks: Task[] = [];
  pack.tasks.forEach((e: unknown, i) => {
    const entry = (e && typeof e === "object" ? e : {}) as Partial<PackTaskEntry>;
    const where = typeof entry.key === "string" && entry.key ? `task "${entry.key}"` : `task ${i + 1}`;
    const problem: Problem = (msg) => void report.problems.push(`${where}: ${msg}`);
    if (!e || typeof e !== "object" || Array.isArray(e)) return problem("not an object");
    if (typeof entry.key !== "string" || !KEY_RE.test(entry.key)) return problem("key missing (letters, digits, . _ -)");
    if (keys.has(entry.key)) return problem("duplicate key");
    keys.add(entry.key);
    if (!PACK_TYPES.includes(entry.type as TaskType)) return problem(`type "${String(entry.type)}" can't be in a pack`);
    const type = entry.type as TaskType;
    const statIds = uniqueStrings(entry.statIds);
    if (!statIds.length) return problem("no statIds");
    const unknown = statIds.filter((id) => !ctx.stats.has(id));
    if (unknown.length) return problem(`unknown stat${unknown.length > 1 ? "s" : ""} ${unknown.join(", ")}`);
    const other = statIds.filter((id) => {
      const s = ctx.stats.get(id);
      return s !== undefined && s !== pack.subject;
    });
    if (other.length) report.warnings.push(`${where}: ${other.join(", ")} belong${other.length > 1 ? "" : "s"} to another subject`);
    const est = typeof entry.estSeconds === "number" ? Math.round(entry.estSeconds) : NaN;
    if (!(est >= PACK_LIMITS.minSeconds && est <= PACK_LIMITS.maxSeconds)) return problem(`estSeconds must be ${PACK_LIMITS.minSeconds}–${PACK_LIMITS.maxSeconds}`);
    const payload = packPayload(type, entry.payload, folder, ctx, problem);
    if (payload === null) return;
    const task = {
      id: packTaskId(pack.id!, entry.key),
      type,
      statIds,
      level: entry.level,
      estSeconds: est,
      payload,
      source: "pack",
      origin: { file: folder, ...(report.examId ? { examId: report.examId } : {}) },
    } as Task;
    const errs = validateTask(task);
    if (errs.length) return problem(errs.join("; "));
    tasks.push(task);
  });
  report.valid = tasks.length;
  return { report, tasks };
}
