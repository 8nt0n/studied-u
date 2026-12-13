// Event notes in the vault (plan §7.1): <data>/Events/<YYYY-MM-DD> <title>.md, parsed with core/events. Any device
// may write (one file per event, no sync conflicts): new notes via vault.create, grade/scope via
// fileManager.processFrontMatter (keeps the user's other keys), attachments via createBinary + vault.process.

import { normalizePath, TFile, type App, type TAbstractFile } from "obsidian";
import {
  appendEmbeds,
  ATTACHMENTS_FOLDER,
  attachmentFileName,
  EVENTS_FOLDER,
  isEventNotePath,
  newEventNote,
  renamedEvent,
  parseEventNote,
  sortEvents,
  splitFrontmatter,
  validateNewEvent,
  withAnalysis,
  withDescription,
  type EventRecord,
  type NewEventInput,
} from "../core/events";

import { analysisPath } from "../core/exams/apply";

export class EventNotes {
  constructor(
    private readonly app: App,
    private readonly dataFolder: () => string,
  ) {}

  folder(): string {
    return normalizePath(`${this.dataFolder()}/${EVENTS_FOLDER}`);
  }

  /** Data-relative path of a vault path, or null outside the data folder. */
  private rel(vaultPath: string): string | null {
    const prefix = `${normalizePath(this.dataFolder())}/`;
    return vaultPath.startsWith(prefix) ? vaultPath.slice(prefix.length) : null;
  }

  /** True for files in Events/ (notes and attachments): used to react to changes. */
  isEventFile(file: TAbstractFile | string): boolean {
    const path = typeof file === "string" ? file : file.path;
    return path === this.folder() || path.startsWith(`${this.folder()}/`);
  }

  private files(): TFile[] {
    return this.app.vault.getMarkdownFiles().filter((f) => {
      const rel = this.rel(f.path);
      return rel !== null && isEventNotePath(rel);
    });
  }

  /** All event notes (fresh from disk, sorted by date). Notes without valid frontmatter are skipped. */
  async list(): Promise<EventRecord[]> {
    const out: EventRecord[] = [];
    for (const f of this.files()) {
      try {
        const e = parseEventNote(f.path, await this.app.vault.read(f));
        if (e) out.push(e);
      } catch (err) {
        console.warn("[studied-u] unreadable event note", f.path, err);
      }
    }
    return sortEvents(out);
  }

  async get(id: string): Promise<EventRecord | null> {
    const f = this.fileOf(id);
    if (!f) return null;
    return parseEventNote(f.path, await this.app.vault.read(f));
  }

  private fileOf(id: string): TFile | null {
    return this.app.vault.getFileByPath(normalizePath(`${this.folder()}/${id}.md`));
  }

  private async ensureFolder(path: string): Promise<void> {
    if (!this.app.vault.getAbstractFileByPath(path)) await this.app.vault.createFolder(path);
  }

  async create(input: NewEventInput): Promise<{ ok: true; event: EventRecord } | { ok: false; errors: string[] }> {
    const ids = new Set(this.files().map((f) => f.basename));
    const errors = validateNewEvent(input, ids);
    if (errors.length) return { ok: false, errors };
    const note = newEventNote(input);
    const path = normalizePath(`${this.dataFolder()}/${note.path}`);
    await this.ensureFolder(normalizePath(this.dataFolder()));
    await this.ensureFolder(this.folder());
    const file = await this.app.vault.create(path, note.text);
    const event = parseEventNote(file.path, note.text);
    if (!event) throw new Error(`[studied-u] new event note unreadable: ${path}`);
    return { ok: true, event };
  }

  /** Title/date rename the note (renameFile keeps links), subject + description are edited in place; grade + scope stay. */
  async update(id: string, patch: { title?: string; date?: string; subject?: string; description?: string }): Promise<{ ok: true; event: EventRecord } | { ok: false; errors: string[] }> {
    const file = this.fileOf(id);
    const event = file ? await this.get(id) : null;
    if (!file || !event) return { ok: false, errors: [`Event not found: ${id}`] };
    const next = renamedEvent(event, patch, new Set(this.files().map((f) => f.basename)));
    if (next.errors.length) return { ok: false, errors: next.errors };
    if (patch.date !== undefined || patch.subject !== undefined)
      await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        if (patch.date !== undefined) fm.date = patch.date;
        if (patch.subject !== undefined) fm.subject = patch.subject;
      });
    if (patch.description !== undefined) {
      const description = patch.description;
      await this.app.vault.process(file, (text) => {
        const { yaml, body } = splitFrontmatter(text);
        return `${yaml === null ? "" : `---\n${yaml}\n---\n`}${withDescription(body, description)}`;
      });
    }
    if (next.id !== id) {
      await this.app.fileManager.renameFile(file, normalizePath(`${this.folder()}/${next.id}.md`));
      const analysis = this.app.vault.getFileByPath(normalizePath(`${this.dataFolder()}/${analysisPath(id)}`));
      if (analysis) await this.app.vault.rename(analysis, normalizePath(`${this.dataFolder()}/${analysisPath(next.id)}`));
    }
    const saved = await this.get(next.id);
    if (!saved) throw new Error(`[studied-u] event note unreadable after the update: ${next.id}`);
    return { ok: true, event: saved };
  }

  /** To the trash (Obsidian's setting: system or .trash), so a mistake can be undone. Attachments stay. */
  async remove(id: string): Promise<void> {
    await this.app.fileManager.trashFile(this.requireFile(id));
  }

  private requireFile(id: string): TFile {
    const f = this.fileOf(id);
    if (!f) throw new Error(`[studied-u] event note not found: ${id}`);
    return f;
  }

  async setGrade(id: string, grade: number | null): Promise<void> {
    if (grade !== null && (!Number.isInteger(grade) || grade < 0 || grade > 15)) throw new Error("grade must be 0–15");
    await this.app.fileManager.processFrontMatter(this.requireFile(id), (fm: Record<string, unknown>) => {
      fm.grade = grade;
    });
  }

  async setScope(id: string, statIds: readonly string[]): Promise<void> {
    await this.app.fileManager.processFrontMatter(this.requireFile(id), (fm: Record<string, unknown>) => {
      fm.scope = [...statIds];
    });
  }

  /** Writes or replaces the "## Analyse" section (plan §7.3). */
  async setAnalysis(id: string, section: string): Promise<void> {
    await this.app.vault.process(this.requireFile(id), (text) => withAnalysis(text, section));
  }

  /** Saves files into Events/attachments ("<id> - <name>") and embeds them at the end of the note. */
  async addAttachments(id: string, files: readonly { name: string; data: ArrayBuffer }[]): Promise<string[]> {
    const note = this.requireFile(id);
    const folder = normalizePath(`${this.dataFolder()}/${ATTACHMENTS_FOLDER}`);
    await this.ensureFolder(this.folder());
    await this.ensureFolder(folder);
    const dir = this.app.vault.getFolderByPath(folder);
    const taken = new Set((dir?.children ?? []).map((c) => c.name));
    const paths: string[] = [];
    for (const f of files) {
      const name = attachmentFileName(id, f.name, taken);
      taken.add(name);
      const created = await this.app.vault.createBinary(normalizePath(`${folder}/${name}`), f.data);
      paths.push(created.path);
    }
    await this.app.vault.process(note, (text) => appendEmbeds(text, paths));
    return paths;
  }
}
