// Pure helpers of the Review inbox screen (tested in model.test.ts).
import type { ReviewBlockVM, ReviewNoteVM, ReviewStatVM } from "../vm/review";
import { trk } from "../../core/i18n";

/** The note shown in the panel: the `note` route param, else the first one. */
export function selectedNote(notes: readonly ReviewNoteVM[], file: string | undefined): ReviewNoteVM | null {
  return notes.find((n) => n.file === file) ?? notes[0] ?? null;
}

/** Trimmed stats without empty texts (what gets saved). */
export function cleanStats(stats: readonly ReviewStatVM[]): ReviewStatVM[] {
  return stats.map((s) => ({ ...s, text: s.text.replace(/\s+/g, " ").trim() })).filter((s) => s.text);
}

/** Accepting a block whose stats were all deleted would only write an ID: those blocks are rejected instead. */
export function acceptPlan(blocks: readonly ReviewBlockVM[]): { accept: string[]; reject: string[] } {
  const accept: string[] = [];
  const reject: string[] = [];
  for (const b of blocks) (cleanStats(b.stats).length ? accept : reject).push(b.hash);
  return { accept, reject };
}

export function statCount(notes: readonly ReviewNoteVM[]): number {
  return notes.reduce((n, x) => n + x.blocks.reduce((m, b) => m + b.stats.length, 0), 0);
}

export function sameStats(a: readonly ReviewStatVM[], b: readonly ReviewStatVM[]): boolean {
  return a.length === b.length && a.every((s, i) => s.text === b[i].text && s.tier === b[i].tier && s.kind === b[i].kind);
}

export const KIND_LABELS: Record<string, string> = {
  begriff: trk("Term"),
  zusammenhang: trk("Relation"),
  ablauf: trk("Process"),
  formel: trk("Formula"),
  methode: trk("Method"),
  fakt: trk("Fact"),
  skill: trk("Skill"),
};

export const BLOCK_LABELS: Record<string, string> = {
  paragraph: trk("Paragraph"),
  listItem: trk("List item"),
  table: trk("Table"),
  callout: trk("Callout"),
  blockquote: trk("Quote"),
};
