import { type StorageAdapter, joinPath, parentPath } from "./adapter";

/** In-memory StorageAdapter for tests (and the preview). */
export class MemoryStorage implements StorageAdapter {
  readonly files = new Map<string, string>();
  readonly folders = new Set<string>();

  constructor(initial: Record<string, string> = {}) {
    for (const [p, d] of Object.entries(initial)) this.put(joinPath(p), d);
  }

  private put(path: string, data: string): void {
    this.addFolders(parentPath(path));
    this.files.set(path, data);
  }

  private addFolders(path: string): void {
    for (let p = path; p; p = parentPath(p)) {
      if (this.files.has(p)) throw new Error(`"${p}" is a file`);
      this.folders.add(p);
    }
  }

  async readText(path: string): Promise<string> {
    const data = this.files.get(joinPath(path));
    if (data === undefined) throw new Error(`File not found: ${path}`);
    return data;
  }

  async writeText(path: string, data: string): Promise<void> {
    this.put(joinPath(path), data);
  }

  async appendText(path: string, data: string): Promise<void> {
    const p = joinPath(path);
    this.put(p, (this.files.get(p) ?? "") + data);
  }

  async exists(path: string): Promise<boolean> {
    const p = joinPath(path);
    return p === "" || this.files.has(p) || this.folders.has(p);
  }

  async list(path: string): Promise<{ files: string[]; folders: string[] }> {
    const dir = joinPath(path);
    const isChild = (p: string) => parentPath(p) === dir;
    return {
      files: [...this.files.keys()].filter(isChild).sort(),
      folders: [...this.folders].filter(isChild).sort(),
    };
  }

  async mkdir(path: string): Promise<void> {
    this.addFolders(joinPath(path));
  }
}
