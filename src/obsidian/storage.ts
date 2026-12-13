import { type App, normalizePath, TFile, type Vault } from "obsidian";
import { type StorageAdapter, joinPath, parentPath, validateDataFolder } from "../core/storage/adapter";

/**
 * StorageAdapter on the vault, rooted at the data folder (default "Studied.u" at the vault root).
 * Writes go through the Vault API (create/modify/append/createFolder) so Obsidian's index, other plugins and
 * Remotely Save see every change. Only when a file exists on disk but isn't indexed yet (e.g. just synced in)
 * does it fall back to the raw adapter. Listing uses the adapter, so it reflects what is on disk.
 */
export class VaultStorage implements StorageAdapter {
  readonly root: string;

  constructor(
    private readonly vault: Vault,
    dataFolder: string,
  ) {
    const v = validateDataFolder(dataFolder);
    if (!v.ok) throw new Error(`[studied-u] ${v.error}`);
    this.root = normalizePath(v.path);
  }

  private full(path: string): string {
    return normalizePath(joinPath(this.root, path));
  }

  private rel(fullPath: string): string {
    return fullPath === this.root ? "" : fullPath.slice(this.root.length + 1);
  }

  private file(full: string): TFile | null {
    const f = this.vault.getAbstractFileByPath(full);
    return f instanceof TFile ? f : null;
  }

  async readText(path: string): Promise<string> {
    const full = this.full(path);
    const f = this.file(full);
    return f ? this.vault.read(f) : this.vault.adapter.read(full);
  }

  async writeText(path: string, data: string): Promise<void> {
    const full = this.full(path);
    const f = this.file(full);
    if (f) return this.vault.modify(f, data);
    await this.mkdir(parentPath(path));
    if (await this.vault.adapter.exists(full)) return this.vault.adapter.write(full, data);
    await this.vault.create(full, data);
  }

  async appendText(path: string, data: string): Promise<void> {
    const full = this.full(path);
    const f = this.file(full);
    if (f) return this.vault.append(f, data);
    await this.mkdir(parentPath(path));
    if (await this.vault.adapter.exists(full)) return this.vault.adapter.append(full, data);
    await this.vault.create(full, data);
  }

  /** Binary files (podcast audio) stay out of StorageAdapter: only the Obsidian side touches them. */
  async writeBinary(path: string, data: Uint8Array): Promise<void> {
    await this.mkdir(parentPath(path));
    await this.vault.adapter.writeBinary(this.full(path), data.slice().buffer);
  }

  readBinary(path: string): Promise<ArrayBuffer> {
    return this.vault.adapter.readBinary(this.full(path));
  }

  async exists(path: string): Promise<boolean> {
    const full = this.full(path);
    return this.vault.getAbstractFileByPath(full) !== null || this.vault.adapter.exists(full);
  }

  async list(path: string): Promise<{ files: string[]; folders: string[] }> {
    const full = this.full(path);
    if (!(await this.vault.adapter.exists(full))) return { files: [], folders: [] };
    const listed = await this.vault.adapter.list(full);
    return {
      files: listed.files.map((p) => this.rel(normalizePath(p))).sort(),
      folders: listed.folders.map((p) => this.rel(normalizePath(p))).sort(),
    };
  }

  async mkdir(path: string): Promise<void> {
    let cur = this.root;
    for (const seg of ["", ...joinPath(path).split("/").filter(Boolean)]) {
      if (seg) cur = `${cur}/${seg}`;
      if (this.vault.getAbstractFileByPath(cur) || (await this.vault.adapter.exists(cur))) continue;
      try {
        await this.vault.createFolder(cur);
      } catch (e) {
        // Another write may have created it meanwhile.
        if (!(await this.vault.adapter.exists(cur))) throw e;
      }
    }
  }
}

export function vaultStorage(app: App, dataFolder: string): VaultStorage {
  return new VaultStorage(app.vault, dataFolder);
}
