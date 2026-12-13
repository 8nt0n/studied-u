/**
 * Minimal file access the data layer needs. Paths are relative to the data folder ("log/abc/2026-10.jsonl"),
 * "/"-separated, without leading or trailing slash; "" is the data folder itself.
 * Implementations: MemoryStorage (tests), src/obsidian/storage.ts (vault).
 */
export interface StorageAdapter {
  readText(path: string): Promise<string>;
  /** Creates the file (and missing parent folders) or replaces its content. */
  writeText(path: string, data: string): Promise<void>;
  /** Appends to the file, creating it (and missing parent folders) if needed. */
  appendText(path: string, data: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  /** Direct children of a folder as relative paths; empty lists if the folder doesn't exist. */
  list(path: string): Promise<{ files: string[]; folders: string[] }>;
  /** Creates the folder and its parents; no-op if it exists. */
  mkdir(path: string): Promise<void>;
}

/** Joins path segments, dropping empty ones and duplicate slashes. */
export function joinPath(...parts: string[]): string {
  return parts
    .flatMap((p) => p.split("/"))
    .filter((s) => s.length > 0)
    .join("/");
}

export function parentPath(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/**
 * Checks a data folder name. It must be a normal vault folder: Remotely Save skips every path segment that
 * starts with "." or "_", so such a folder would never sync. Returns the normalized path or an error message.
 */
export function validateDataFolder(input: string): { ok: true; path: string } | { ok: false; error: string } {
  const path = joinPath(input.trim().replace(/\\/g, "/"));
  if (!path) return { ok: false, error: "The data folder must not be empty." };
  for (const seg of path.split("/")) {
    if (seg === "." || seg === "..") return { ok: false, error: `"${seg}" is not allowed in the data folder path.` };
    if (seg.startsWith(".") || seg.startsWith("_"))
      return { ok: false, error: `"${seg}" starts with "${seg[0]}": Remotely Save would not sync it.` };
  }
  return { ok: true, path };
}
