// Reading <data>/packs and reconciling the task bank (plan §15.3). Main device only: it is the one writer of
// imported tasks; the PC only writes pack files. Packs whose pack.json can't be read (still syncing, newer version)
// keep their tasks as they are; tasks of deleted packs, and of keys gone from a readable pack, are retired.

import type { Task } from "../model/task";
import { joinPath, type StorageAdapter } from "../storage/adapter";
import type { TaskBank } from "../tasks/bank";
import { PACKS_DIR, PACK_FILE, PACK_LIMITS, parsePack, type PackContext, type PackFileInfo, type PackReport, type ParsedPack } from "./pack";

/** Sub-folder depth read below a pack folder (images/…). */
const MAX_DEPTH = 3;
const HTML_RE = /\.html?$/i;

export interface PackScanHost {
  storage: StorageAdapter;
  /** Size in bytes of a data-folder relative file; -1 if unknown. */
  size(path: string): Promise<number>;
  context: Omit<PackContext, "files">;
}

const skipped = (name: string) => name.startsWith(".") || name.startsWith("_");

async function listFiles(storage: StorageAdapter, folder: string, depth = 0): Promise<string[]> {
  const { files, folders } = await storage.list(folder);
  const out = files.filter((f) => !skipped(f.split("/").pop() ?? ""));
  if (depth < MAX_DEPTH) for (const sub of folders) if (!skipped(sub.split("/").pop() ?? "")) out.push(...(await listFiles(storage, sub, depth + 1)));
  return out;
}

/** Every pack folder below <data>/packs, checked (read-only: any device may call it). */
export async function scanPacks(host: PackScanHost): Promise<ParsedPack[]> {
  const { storage } = host;
  if (!(await storage.exists(PACKS_DIR))) return [];
  const { folders } = await storage.list(PACKS_DIR);
  const out: ParsedPack[] = [];
  const ids = new Map<string, string>();
  for (const folder of [...folders].sort()) {
    if (skipped(folder.split("/").pop() ?? "")) continue;
    const files = new Map<string, PackFileInfo>();
    for (const path of await listFiles(storage, folder)) {
      const rel = path.slice(folder.length + 1);
      const info: PackFileInfo = { size: await host.size(path).catch(() => -1) };
      if (HTML_RE.test(rel) && info.size <= PACK_LIMITS.htmlBytes) info.text = await storage.readText(path).catch(() => undefined);
      files.set(rel, info);
    }
    const text = files.has(PACK_FILE) ? await storage.readText(joinPath(folder, PACK_FILE)).catch(() => null) : null;
    const parsed = parsePack(folder, text, { ...host.context, files });
    // A copied folder keeps the pack id, and its tasks would take over the original's ids.
    const id = parsed.report.id;
    if (id && ids.has(id)) {
      parsed.report.problems.push(`same id as "${ids.get(id)}": give the copy its own id`);
      parsed.report.broken = true;
      parsed.report.valid = 0;
      parsed.tasks = [];
    } else if (id) ids.set(id, folder);
    out.push(parsed);
  }
  return out;
}

export interface PackSubjectResult {
  added: number;
  updated: number;
  unchanged: number;
  retired: number;
}

export interface PackSyncResult {
  packs: PackReport[];
  subjects: Record<string, PackSubjectResult>;
}

/**
 * Writes the packs' tasks into this device's bank files and retires pack tasks that are gone: their folder was
 * deleted, their key left a readable pack.json, or a task stopped passing the checks (e.g. its stat was deleted).
 */
export async function syncPacks(bank: TaskBank, packs: readonly ParsedPack[]): Promise<PackSyncResult> {
  const bySubject = new Map<string, Task[]>();
  for (const p of packs) {
    if (!p.report.subject || !p.tasks.length) continue;
    bySubject.set(p.report.subject, [...(bySubject.get(p.report.subject) ?? []), ...p.tasks]);
  }
  // Packs that couldn't be read keep what they had.
  const keep = new Set(packs.filter((p) => p.report.broken).map((p) => p.report.folder));
  const result: PackSyncResult = { packs: packs.map((p) => p.report), subjects: {} };
  const subjects = new Set([...bySubject.keys(), ...(await bank.subjects())]);
  for (const subject of [...subjects].sort()) {
    const tasks = bySubject.get(subject) ?? [];
    const up = tasks.length ? await bank.upsert(subject, tasks) : null;
    const ids = new Set(tasks.map((t) => t.id));
    const stale = (await bank.load(subject)).tasks.filter((t) => t.source === "pack" && !ids.has(t.id) && !keep.has(t.origin?.file ?? "")).map((t) => t.id);
    const retired = stale.length ? await bank.retire(subject, stale) : [];
    if (up || retired.length) result.subjects[subject] = { added: up?.added.length ?? 0, updated: up?.updated.length ?? 0, unchanged: up?.unchanged ?? 0, retired: retired.length };
  }
  return result;
}
