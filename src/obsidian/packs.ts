// Quiz packs in Obsidian (plan §15.3): `plugin.packs`. Any device can check the packs in <data>/packs (Settings
// list); the main device imports them into its task bank: on start, a few seconds after a sync changed a pack
// file, when the app comes back to the front and the pack files changed (a sync that fired no vault events), and
// from Settings › Quiz packs. Pack tasks then show up in the Daily, Test-Prep and "Practise pack".

import { normalizePath, type App } from "obsidian";
import type { DeviceSettings } from "../core/model/settings";
import { PACKS_DIR, packTitleOf, scanPacks, syncPacks, type PackScanHost, type PackSyncResult, type ParsedPack } from "../core/packs";
import { runId } from "../core/session/extras";
import type { StatsPipeline } from "../core/stats/pipeline";
import { TaskBank } from "../core/tasks/bank";
import type { DataLayer } from "./data";
import type { EventNotes } from "./events";
import type { StudyLoop } from "./loop";
import type { VaultScanner } from "./scanner";
import { tr } from "../core/i18n";

export interface PackHost {
  app: App;
  settings: DeviceSettings;
  data: DataLayer;
  scanner: Pick<VaultScanner, "subjectIndex">;
  stats: Pick<StatsPipeline, "refresh" | "loadError" | "stats">;
  events: Pick<EventNotes, "list">;
  /**
   * "Practise pack" runs are Focus sessions of the loop. Home and the Calendar reload after an import that changed
   * tasks (bank writes fire no vault event everywhere).
   */
  loop: Pick<StudyLoop, "context" | "extras" | "changes">;
}

export interface PackImport {
  at: string;
  result: PackSyncResult;
}

export class PackLibrary {
  /** The last import on this device (`plugin.packs.last` for CDP checks). */
  last: PackImport | null = null;
  private timer: number | null = null;
  private running: Promise<unknown> = Promise.resolve();
  /** File list + sizes + times of <data>/packs at the last import. */
  private imported: string | null = null;

  constructor(private readonly p: PackHost) {}

  /** A vault path inside <data>/packs. */
  isPackPath(path: string): boolean {
    return path.startsWith(`${this.p.settings.dataFolder}/${PACKS_DIR}/`);
  }

  private async scanHost(): Promise<PackScanHost | null> {
    const index = this.p.scanner.subjectIndex();
    if (!index) return null;
    let events: Set<string> | undefined;
    try {
      events = new Set((await this.p.events.list()).map((e) => e.id));
    } catch {
      events = undefined;
    }
    const folder = this.p.settings.dataFolder;
    const adapter = this.p.app.vault.adapter;
    return {
      storage: this.p.data.storage,
      size: async (path) => (await adapter.stat(normalizePath(`${folder}/${path}`)))?.size ?? -1,
      context: {
        dataFolder: folder,
        stats: new Map(this.p.stats.stats.stats.map((s) => [s.id, s.subject])),
        subjects: new Set(index.subjects.map((s) => s.id)),
        ...(events ? { events } : {}),
      },
    };
  }

  /** Checks every pack without writing anything (any device). Empty until the first scan of the vault is done. */
  async scan(): Promise<ParsedPack[]> {
    const host = await this.scanHost();
    return host ? scanPacks(host) : [];
  }

  /** Main device: imports the packs into this device's bank files (one run at a time). Null = not imported. */
  sync(): Promise<PackImport | null> {
    const run = this.running.then(() => this.syncNow());
    this.running = run.catch(() => undefined);
    return run;
  }

  private async syncNow(): Promise<PackImport | null> {
    if (!this.p.settings.isMainDevice) return null;
    await this.p.stats.refresh();
    // Without stats every task would look broken and be retired.
    if (this.p.stats.loadError || !this.p.stats.stats.stats.length) return null;
    const host = await this.scanHost();
    if (!host) return null;
    const fingerprint = await this.fingerprint();
    const packs = await scanPacks(host);
    const result = await syncPacks(new TaskBank(this.p.data.storage, this.p.data.deviceId), packs);
    this.imported = fingerprint;
    this.last = { at: new Date().toISOString(), result };
    if (Object.values(result.subjects).some((s) => s.added || s.updated || s.retired)) this.p.loop.changes.trigger();
    return this.last;
  }

  /** The pack's title as of the last import, else from its folder name. */
  title(folder: string): string {
    return this.last?.result.packs.find((r) => r.folder === folder)?.title ?? packTitleOf(folder);
  }

  /**
   * "Practise pack" (plan §15.4): a Focus for today with only this pack's tasks, from the exam page or Settings ›
   * Quiz packs (packs without an exam have no exam page). Returns the run to open, or why there is none.
   */
  async practise(folder: string): Promise<{ sessionId?: string; message: string }> {
    const title = this.title(folder);
    try {
      const ctx = await this.p.loop.context();
      const s = await this.p.loop.extras.createPackFocus(folder, title, ctx);
      this.p.loop.changes.trigger();
      return { sessionId: runId(s.id, ctx.today), message: tr("{title} is in today’s TO-DO’s.", { title }) };
    } catch (e) {
      return { message: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Every file below <data>/packs with size and time: cheap to compute, changes whenever a sync touched a pack. */
  private async fingerprint(): Promise<string> {
    const adapter = this.p.app.vault.adapter;
    const root = normalizePath(`${this.p.settings.dataFolder}/${PACKS_DIR}`);
    if (!(await adapter.exists(root))) return "";
    const lines: string[] = [];
    const walk = async (dir: string, depth: number): Promise<void> => {
      const { files, folders } = await adapter.list(dir);
      for (const f of files) {
        const s = await adapter.stat(f);
        lines.push(`${f}|${s?.size ?? -1}|${s?.mtime ?? 0}`);
      }
      if (depth < 4) for (const d of folders) await walk(d, depth + 1);
    };
    await walk(root, 0);
    return lines.sort().join("\n");
  }

  /** Main device: imports if the pack files changed since the last import (for syncs that fire no vault events). */
  async checkForChanges(): Promise<void> {
    if (!this.p.settings.isMainDevice || this.timer !== null) return;
    if ((await this.fingerprint()) !== this.imported) this.schedule(500);
  }

  /** Debounced sync after pack files changed (a sync writes a pack file by file). */
  schedule(ms = 4000): void {
    if (!this.p.settings.isMainDevice) return;
    this.cancel();
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.sync().catch((e: unknown) => console.error("[studied-u] importing quiz packs failed", e));
    }, ms);
  }

  cancel(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }
}
