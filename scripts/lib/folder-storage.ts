// Read-only StorageAdapter on a folder of the PC (the vault's data folder), for the pack scripts
// (pack-check, pack-context). Every write throws: the PC only ever writes pack files, and those by hand.

import { promises as fs } from "node:fs";
import path from "node:path";
import type { StorageAdapter } from "../../src/core/storage/adapter";

export class FolderStorage implements StorageAdapter {
  constructor(private readonly root: string) {}

  /** Absolute path of a data-relative path. */
  abs(p: string): string {
    return path.join(this.root, ...p.split("/").filter(Boolean));
  }

  readText(p: string): Promise<string> {
    return fs.readFile(this.abs(p), "utf8");
  }

  async exists(p: string): Promise<boolean> {
    return fs.stat(this.abs(p)).then(
      () => true,
      () => false,
    );
  }

  async list(p: string): Promise<{ files: string[]; folders: string[] }> {
    const entries = await fs.readdir(this.abs(p), { withFileTypes: true }).catch(() => []);
    const rel = (name: string) => (p ? `${p}/${name}` : name);
    return { files: entries.filter((e) => e.isFile()).map((e) => rel(e.name)), folders: entries.filter((e) => e.isDirectory()).map((e) => rel(e.name)) };
  }

  /** File size in bytes, -1 if it doesn't exist. */
  async size(p: string): Promise<number> {
    return (await fs.stat(this.abs(p)).catch(() => null))?.size ?? -1;
  }

  writeText(): Promise<void> {
    throw new Error("read-only storage");
  }

  appendText(): Promise<void> {
    throw new Error("read-only storage");
  }

  mkdir(): Promise<void> {
    throw new Error("read-only storage");
  }
}
