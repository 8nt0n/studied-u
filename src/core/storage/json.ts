import type { StorageAdapter } from "./adapter";

/**
 * Versioned JSON files. On disk: `{ "version": 1, "data": … }`. A file without the envelope is read as version 0
 * with the whole content as data, so hand-written files work too.
 */
export interface JsonSpec<T> {
  /** Current schema version (≥ 1). */
  version: number;
  /** Used when the file is missing. */
  defaults: () => T;
  /**
   * Turns data of an older version into the current shape. Called once with the stored version
   * (0 = no envelope). Without it, older data is passed through `normalize` as is.
   */
  migrate?: (data: unknown, fromVersion: number) => unknown;
  /** Validates / fills defaults after reading (and after migrating). */
  normalize?: (data: unknown) => T;
}

export class SchemaVersionError extends Error {
  constructor(
    readonly path: string,
    readonly found: number,
    readonly supported: number,
  ) {
    super(`${path} has schema version ${found}, this plugin version supports up to ${supported}. Update Studied.u.`);
  }
}

export function decodeVersioned<T>(text: string, spec: JsonSpec<T>, path = "(json)"): { data: T; migrated: boolean } {
  const raw: unknown = JSON.parse(text);
  let version = 0;
  let data: unknown = raw;
  if (raw && typeof raw === "object" && !Array.isArray(raw) && "version" in raw && "data" in raw) {
    const v = (raw as { version: unknown }).version;
    if (typeof v === "number" && Number.isInteger(v) && v >= 0) {
      version = v;
      data = (raw as { data: unknown }).data;
    }
  }
  if (version > spec.version) throw new SchemaVersionError(path, version, spec.version);
  const migrated = version < spec.version;
  if (migrated && spec.migrate) data = spec.migrate(data, version);
  return { data: spec.normalize ? spec.normalize(data) : (data as T), migrated };
}

export function encodeVersioned<T>(data: T, spec: Pick<JsonSpec<T>, "version">): string {
  return JSON.stringify({ version: spec.version, data }, null, 2) + "\n";
}

/** Reads a versioned JSON file; missing file → defaults. Migrated data is not written back automatically. */
export async function readJson<T>(storage: StorageAdapter, path: string, spec: JsonSpec<T>): Promise<T> {
  if (!(await storage.exists(path))) return spec.defaults();
  return decodeVersioned(await storage.readText(path), spec, path).data;
}

export async function writeJson<T>(storage: StorageAdapter, path: string, data: T, spec: Pick<JsonSpec<T>, "version">): Promise<void> {
  await storage.writeText(path, encodeVersioned(data, spec));
}

/** One JSON object per line. Each line may carry `v` (schema version, missing = 1). */
export interface JsonlSpec<T> {
  version: number;
  /** Upgrades a line of an older version; return null to drop it. */
  migrate?: (line: Record<string, unknown>, fromVersion: number) => Record<string, unknown> | null;
  /** Final check per line; return null to drop it. */
  normalize?: (line: Record<string, unknown>) => T | null;
}

export interface JsonlResult<T> {
  items: T[];
  /** Lines that were not valid JSON objects (e.g. a half-synced last line) or were dropped. */
  bad: number;
  /** Lines from a newer schema version than this plugin knows (skipped). */
  newer: number;
}

export function parseJsonl<T>(text: string, spec: JsonlSpec<T>): JsonlResult<T> {
  const out: JsonlResult<T> = { items: [], bad: 0, newer: 0 };
  for (const line of text.split("\n")) {
    const s = line.trim();
    if (!s) continue;
    let obj: unknown;
    try {
      obj = JSON.parse(s);
    } catch {
      out.bad++;
      continue;
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      out.bad++;
      continue;
    }
    let rec: Record<string, unknown> | null = obj as Record<string, unknown>;
    const v = typeof rec.v === "number" ? rec.v : 1;
    if (v > spec.version) {
      out.newer++;
      continue;
    }
    if (v < spec.version && spec.migrate) rec = spec.migrate(rec, v);
    const item = rec && (spec.normalize ? spec.normalize(rec) : (rec as T));
    if (item == null) out.bad++;
    else out.items.push(item);
  }
  return out;
}

/** Serializes one record as a JSONL line (with trailing newline). Newlines inside strings are escaped by JSON. */
export function jsonlLine(record: unknown): string {
  return JSON.stringify(record) + "\n";
}
