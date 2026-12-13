// Task bank (plan §2, §4.2): tasks/<subject>/<device>.json, each device writes only its own file, all files are
// merged on read (union by id; the newest copy of an id wins). Flags are log events (flag_task), the files are never
// edited for them.

import { type Clock, isoTimestamp, systemClock } from "../clock";
import type { DeviceLogEvent, FlagTaskEvent, LogEvent } from "../model/log";
import type { Task, TaskBankFile } from "../model/task";
import { joinPath, type StorageAdapter } from "../storage/adapter";
import { decodeVersioned, encodeVersioned, type JsonSpec } from "../storage/json";
import { validateTask } from "./validate";

export const TASKS_DIR = "tasks";

export const TASK_BANK_SPEC: JsonSpec<TaskBankFile> = {
  version: 1,
  defaults: () => ({ tasks: [] }),
  normalize: (d) => {
    const f = (d && typeof d === "object" ? d : {}) as Partial<TaskBankFile>;
    return { tasks: Array.isArray(f.tasks) ? f.tasks : [] };
  },
};

export function taskBankPath(subject: string, deviceId: string): string {
  return joinPath(TASKS_DIR, subject, `${deviceId}.json`);
}

export interface InvalidTask {
  device: string;
  id: string;
  problems: string[];
}

export interface MergedBank {
  tasks: Task[];
  /** Tasks that failed validation (skipped). */
  invalid: InvalidTask[];
  /** Device files read. */
  devices: string[];
}

const stamp = (t: Task): string => t.updated ?? t.created ?? "";

/**
 * Union by id over all device files. Same id in several files: the newest `updated ?? created` wins, ties go to
 * the larger device id (deterministic on every device). Invalid tasks are dropped and reported. A winner with
 * `retired` set (its pack was deleted) is left out.
 */
export function mergeBankFiles(files: readonly { device: string; tasks: readonly unknown[] }[]): MergedBank {
  const byId = new Map<string, { t: Task; device: string }>();
  const invalid: InvalidTask[] = [];
  const sorted = [...files].sort((a, b) => (a.device < b.device ? -1 : a.device > b.device ? 1 : 0));
  for (const f of sorted) {
    for (const raw of f.tasks) {
      const problems = validateTask(raw);
      const id = raw && typeof raw === "object" && typeof (raw as Task).id === "string" ? (raw as Task).id : "?";
      if (problems.length) {
        invalid.push({ device: f.device, id, problems });
        continue;
      }
      const t = raw as Task;
      const prev = byId.get(t.id);
      if (!prev || stamp(t) >= stamp(prev.t)) byId.set(t.id, { t, device: f.device });
    }
  }
  const tasks = [...byId.values()]
    .map((x) => x.t)
    .filter((t) => !t.retired)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { tasks, invalid, devices: sorted.map((f) => f.device) };
}

/** A task without the bookkeeping fields, for "did the content change?". */
const content = (t: Task): string => {
  const { created: _c, updated: _u, ...rest } = t;
  return stableJson(rest);
};

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

/**
 * One write at a time per bank file, across every TaskBank instance: card imports, AI jobs, exam analysis and quiz
 * packs each make their own instance and may run at once (read-modify-write would lose tasks otherwise).
 */
const fileLocks = new WeakMap<StorageAdapter, Map<string, Promise<unknown>>>();

function withFileLock<T>(storage: StorageAdapter, path: string, fn: () => Promise<T>): Promise<T> {
  let locks = fileLocks.get(storage);
  if (!locks) fileLocks.set(storage, (locks = new Map<string, Promise<unknown>>()));
  const run = (locks.get(path) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => undefined);
  locks.set(path, tail);
  void tail.then(() => {
    if (locks.get(path) === tail) locks.delete(path);
  });
  return run;
}

export interface UpsertResult {
  added: string[];
  updated: string[];
  unchanged: number;
  /** Rejected by validation (not written). */
  invalid: InvalidTask[];
}

export class TaskBank {
  private readonly clock: Clock;

  constructor(
    private readonly storage: StorageAdapter,
    readonly deviceId: string,
    clock?: Clock,
  ) {
    this.clock = clock ?? systemClock;
  }

  /** Subject folders that have a bank. */
  async subjects(): Promise<string[]> {
    const { folders } = await this.storage.list(TASKS_DIR);
    return folders.map((f) => f.split("/").pop()!).sort();
  }

  private async readFile(path: string): Promise<TaskBankFile> {
    if (!(await this.storage.exists(path))) return TASK_BANK_SPEC.defaults();
    return decodeVersioned(await this.storage.readText(path), TASK_BANK_SPEC, path).data;
  }

  /** All devices' files of a subject, merged. */
  async load(subject: string): Promise<MergedBank> {
    const { files } = await this.storage.list(joinPath(TASKS_DIR, subject));
    const parts: { device: string; tasks: unknown[] }[] = [];
    for (const f of files) {
      const m = /\/([^/]+)\.json$/.exec(f);
      if (!m) continue;
      try {
        parts.push({ device: m[1], tasks: (await this.readFile(f)).tasks });
      } catch (e) {
        // A newer schema (or a broken file) from another device must not take the whole bank down.
        console.warn(`[studied-u] skipping task file ${f}`, e);
      }
    }
    return mergeBankFiles(parts);
  }

  /** Every subject's bank. */
  async loadAll(): Promise<Map<string, MergedBank>> {
    const out = new Map<string, MergedBank>();
    for (const s of await this.subjects()) out.set(s, await this.load(s));
    return out;
  }

  /**
   * Adds new tasks and replaces changed ones (by id) in THIS device's file. A task whose content equals the merged
   * copy is left alone, so re-importing the same cards writes nothing. Changed tasks keep `created` and get `updated`.
   */
  upsert(subject: string, tasks: readonly Task[]): Promise<UpsertResult> {
    const path = taskBankPath(subject, this.deviceId);
    return withFileLock(this.storage, path, () => this.upsertLocked(subject, path, tasks));
  }

  private async upsertLocked(subject: string, path: string, tasks: readonly Task[]): Promise<UpsertResult> {
    const res: UpsertResult = { added: [], updated: [], unchanged: 0, invalid: [] };
    const merged = new Map((await this.load(subject)).tasks.map((t) => [t.id, t]));
    const own = await this.readFile(path);
    const ownIdx = new Map(own.tasks.map((t, i) => [t.id, i]));
    const now = isoTimestamp(this.clock.now());
    const seen = new Set<string>();
    for (const t of tasks) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      const problems = validateTask(t);
      if (problems.length) {
        res.invalid.push({ device: this.deviceId, id: t.id, problems });
        continue;
      }
      const prev = merged.get(t.id);
      if (prev && content(prev) === content(t)) {
        res.unchanged++;
        continue;
      }
      const next: Task = prev ? { ...t, created: prev.created ?? t.created ?? now, updated: now } : { ...t, created: t.created ?? now };
      if (!prev) delete next.updated;
      const i = ownIdx.get(t.id);
      if (i !== undefined) own.tasks[i] = next;
      else {
        ownIdx.set(t.id, own.tasks.length);
        own.tasks.push(next);
      }
      (prev ? res.updated : res.added).push(t.id);
    }
    if (res.added.length || res.updated.length) await this.storage.writeText(path, encodeVersioned(own, TASK_BANK_SPEC));
    return res;
  }

  /**
   * Retires tasks (a deleted quiz pack, plan §15.3): a copy with `retired` + `updated` set goes into THIS device's
   * file, so it wins the merge on every device, which then leaves the task out. Logs keep its history; upserting the
   * same id later brings it back. Returns the ids retired (unknown or already retired ids are skipped).
   */
  retire(subject: string, ids: readonly string[]): Promise<string[]> {
    const path = taskBankPath(subject, this.deviceId);
    return withFileLock(this.storage, path, () => this.retireLocked(subject, path, ids));
  }

  private async retireLocked(subject: string, path: string, ids: readonly string[]): Promise<string[]> {
    const merged = new Map((await this.load(subject)).tasks.map((t) => [t.id, t]));
    const own = await this.readFile(path);
    const ownIdx = new Map(own.tasks.map((t, i) => [t.id, i]));
    const now = isoTimestamp(this.clock.now());
    const done: string[] = [];
    for (const id of new Set(ids)) {
      const prev = merged.get(id);
      if (!prev) continue;
      const next: Task = { ...prev, retired: now, updated: now };
      const i = ownIdx.get(id);
      if (i !== undefined) own.tasks[i] = next;
      else {
        ownIdx.set(id, own.tasks.length);
        own.tasks.push(next);
      }
      done.push(id);
    }
    if (done.length) await this.storage.writeText(path, encodeVersioned(own, TASK_BANK_SPEC));
    return done;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// What the log says about tasks

/** Flagged tasks (disabled): task id → the latest flag event. */
export function flaggedTasks(events: readonly (LogEvent | DeviceLogEvent)[]): Map<string, FlagTaskEvent> {
  const out = new Map<string, FlagTaskEvent>();
  for (const e of events) {
    if (e.ev !== "flag_task") continue;
    if (e.cleared) out.delete(e.task);
    else out.set(e.task, e);
  }
  return out;
}

/** Task id → time (ms) it was last shown (answer, skip or timeout). */
export function lastShown(events: readonly (LogEvent | DeviceLogEvent)[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) {
    if (e.ev !== "answer" && e.ev !== "skip" && e.ev !== "timeout") continue;
    const ms = Date.parse(e.t);
    if (Number.isFinite(ms) && ms > (out.get(e.task) ?? -Infinity)) out.set(e.task, ms);
  }
  return out;
}

/** Task id → mean answer time in seconds (for learned estSeconds, §4.2), from answer events. */
export function meanAnswerSeconds(events: readonly (LogEvent | DeviceLogEvent)[]): Map<string, number> {
  const acc = new Map<string, { s: number; n: number }>();
  for (const e of events) {
    if (e.ev !== "answer") continue;
    const a = acc.get(e.task) ?? { s: 0, n: 0 };
    a.s += e.ms / 1000;
    a.n++;
    acc.set(e.task, a);
  }
  return new Map([...acc].map(([k, v]) => [k, v.s / v.n]));
}
