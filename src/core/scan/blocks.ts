// Note → blocks (plan §3.1, §3.3): every anchorable block of a note with its normalized text, content hash (the
// `^su-…` marker is not part of it), existing anchor, heading path and kind. Blocks that are part of a Spaced
// Repetition card are marked `flashcard` so extraction skips them (cards are imported as tasks, §4.3).
// Pure: the input is the note text plus Obsidian-like section info (see markdown.ts).

import { findAnchorInLine, findBlockIdInLine, isAnchorId, stripBlockIds } from "../anchors/anchor-id";
import type { AnchorBlockKind } from "../anchors/placement";
import { hashText } from "./hash";
import type { HeadingInfo, ListItemInfo, SectionInfo } from "./markdown";
import { parseSrNote, type SrCard, type SrParseOptions, stripSrComments } from "./sr-cards";

export type BlockKind = AnchorBlockKind;

export interface Block {
  /** Vault path of the note. */
  file: string;
  kind: BlockKind;
  /** 0-based inclusive lines of the block itself (an own-line marker below it is not included). */
  startLine: number;
  endLine: number;
  /** Normalized text: marker and SR comments removed, list/quote markers stripped, whitespace collapsed. */
  text: string;
  /** hashText(text). Compared with `AtomicStat.sourceHash`. */
  hash: string;
  /** Existing Studied.u anchor ("su-k3x9qa"), if any. */
  anchor?: string;
  /** Line that holds the anchor marker (for re-anchoring a copy). */
  markerLine?: number;
  /**
   * A block ID that is not ours (`^my-id`, Excalidraw element IDs). Such a block is never anchored: Obsidian only
   * uses the last ID of a block, so a second one would break the user's links and embeds. Not part of `text`.
   */
  foreignId?: string;
  /** Headings above the block, outermost first. */
  headingPath: string[];
  /** Part of a Spaced Repetition card: never extracted. */
  flashcard: boolean;
}

export interface NoteInput {
  path: string;
  text: string;
  sections: readonly SectionInfo[];
  listItems?: readonly ListItemInfo[];
  headings?: readonly HeadingInfo[];
  /** Frontmatter tags (from metadataCache), passed on to the SR card parser. */
  frontmatterTags?: readonly string[];
}

export interface NoteBlocks {
  path: string;
  blocks: Block[];
  cards: SrCard[];
  isFlashcardNote: boolean;
}

const LIST_MARKER_RE = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/;
const QUOTE_RE = /^\s*(?:>\s?)+/;
const EMBED_RE = /!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g;

/** Line text without block IDs (ours or foreign) at its end. */
const withoutMarker = stripBlockIds;

/** Normalizes block lines for hashing/AI: no markers/block IDs, no SR comments, whitespace collapsed, empty lines dropped. */
export function normalizeBlockText(lines: readonly string[], kind: BlockKind): string {
  return lines
    .map((raw, i) => {
      let l = stripSrComments(withoutMarker(raw));
      if (kind === "listItem" && i === 0) l = l.replace(LIST_MARKER_RE, "");
      if (kind === "callout" || kind === "blockquote") l = l.replace(QUOTE_RE, "");
      return l.normalize("NFC").replace(/\s+/g, " ").trim();
    })
    .filter(Boolean)
    .join("\n");
}

function headingPathAt(headings: readonly HeadingInfo[], line: number): string[] {
  const stack: HeadingInfo[] = [];
  for (const h of headings) {
    if (h.line >= line) break;
    while (stack.length && stack[stack.length - 1]!.level >= h.level) stack.pop();
    stack.push(h);
  }
  return stack.map((h) => cleanHeading(h.heading));
}

/**
 * Heading text as a reader sees it: inline HTML tags (highlights like `<mark style="…">`) removed, spaces collapsed.
 * metadataCache keeps them in `heading`, and they ended up in the Review inbox and the prompts.
 */
export function cleanHeading(h: string): string {
  return h.replace(/<\/?[a-zA-Z][^<>]*>/g, "").replace(/\s+/g, " ").trim() || h.trim();
}

const blankLine = (lines: readonly string[], i: number) => (lines[i] ?? "").trim() === "";

export function extractBlocks(note: NoteInput, srOpts: SrParseOptions = {}): NoteBlocks {
  const lines = note.text.split(/\r?\n/);
  const sr = parseSrNote(note.text, { ...srOpts, ...(note.frontmatterTags ? { frontmatterTags: note.frontmatterTags } : {}) });
  const headings = [...(note.headings ?? [])].sort((a, b) => a.line - b.line);
  const inCard = (start: number, end: number) => sr.cards.some((c) => c.startLine <= end && c.endLine >= start);
  const tagOnly = (line: string) => line.trim() !== "" && line.replace(/(?:^|\s)#[^\s#]+/g, "").trim() === "";

  const sections = [...note.sections].sort((a, b) => a.startLine - b.startLine);
  const items = [...(note.listItems ?? [])].sort((a, b) => a.startLine - b.startLine);
  const blocks: Block[] = [];

  const push = (kind: BlockKind, startLine: number, endLine: number, anchor: { id: string; line: number } | null, foreignId?: string) => {
    const own = lines.slice(startLine, endLine + 1);
    const text = normalizeBlockText(own, kind);
    if (!text) return;
    // Nothing to learn from: a tag line or a lone embed/link.
    if (own.every((l) => l.trim() === "" || tagOnly(withoutMarker(l)))) return;
    if (text.replace(EMBED_RE, "").trim() === "") return;
    const block: Block = {
      file: note.path,
      kind,
      startLine,
      endLine,
      text,
      hash: hashText(text),
      headingPath: headingPathAt(headings, startLine),
      flashcard: inCard(startLine, endLine),
    };
    if (anchor) {
      block.anchor = anchor.id;
      block.markerLine = anchor.line;
    }
    if (foreignId) block.foreignId = foreignId;
    blocks.push(block);
  };

  const inlineAnchor = (from: number, to: number, cacheId?: string): { id: string; line: number } | null => {
    for (let l = to; l >= from; l--) {
      const m = findAnchorInLine(lines[l] ?? "");
      if (m && isAnchorId(m.id) && !m.ownLine) return { id: m.id, line: l };
    }
    if (cacheId && isAnchorId(cacheId)) return { id: cacheId, line: to };
    return null;
  };

  /** A non-Studied.u block ID at the end of `line` (after removing our own marker), or the section's cached one. */
  const foreignId = (line: number, cacheId?: string): string | undefined => {
    if (cacheId && !isAnchorId(cacheId)) return cacheId;
    let l = lines[line] ?? "";
    const own = findAnchorInLine(l);
    if (own) l = l.slice(0, own.from);
    const m = findBlockIdInLine(l);
    return m && !isAnchorId(m.id) ? m.id : undefined;
  };

  for (const s of sections) {
    switch (s.type) {
      case "paragraph": {
        // An own-line marker parsed as its own paragraph belongs to the block above it.
        const only = s.startLine === s.endLine ? findBlockIdInLine(lines[s.startLine] ?? "") : null;
        if (only?.ownLine) continue;
        push("paragraph", s.startLine, s.endLine, inlineAnchor(s.startLine, s.endLine, s.id), foreignId(s.endLine, s.id));
        break;
      }
      case "table":
      case "callout":
      case "blockquote": {
        let anchor: { id: string; line: number } | null = null;
        const markerLine = s.endLine + 2;
        const m = blankLine(lines, s.endLine + 1) ? findAnchorInLine(lines[markerLine] ?? "") : null;
        const any = blankLine(lines, s.endLine + 1) ? findBlockIdInLine(lines[markerLine] ?? "") : null;
        const foreign = s.id && !isAnchorId(s.id) ? s.id : any?.ownLine && !isAnchorId(any.id) ? any.id : foreignId(s.endLine);
        if (m?.ownLine && isAnchorId(m.id)) {
          anchor = { id: m.id, line: markerLine };
        } else if (s.id && isAnchorId(s.id)) {
          anchor = { id: s.id, line: markerLine };
        } else {
          // Marker swallowed into the block's last line (lazy callout line / extra table row).
          const last = findAnchorInLine(lines[s.endLine] ?? "");
          if (last && isAnchorId(last.id)) anchor = { id: last.id, line: s.endLine };
        }
        push(s.type, s.startLine, s.endLine, anchor, foreign);
        break;
      }
      case "list": {
        const inList = items.filter((li) => li.startLine >= s.startLine && li.startLine <= s.endLine);
        if (inList.length === 0) {
          push("paragraph", s.startLine, s.endLine, inlineAnchor(s.startLine, s.endLine, s.id), foreignId(s.endLine, s.id));
          break;
        }
        inList.forEach((li, k) => {
          const next = inList[k + 1];
          let end = Math.min(li.endLine, next ? next.startLine - 1 : li.endLine, s.endLine);
          while (end > li.startLine && blankLine(lines, end)) end--;
          push("listItem", li.startLine, end, inlineAnchor(li.startLine, end, li.id), foreignId(li.startLine, li.id));
        });
        break;
      }
      default:
        break;
    }
  }
  return { path: note.path, blocks, cards: sr.cards, isFlashcardNote: sr.isFlashcardNote };
}

/**
 * Notes that are not text to learn from: Excalidraw drawings (`*.excalidraw.md` or frontmatter `excalidraw-plugin`).
 * Their "paragraphs" are element texts carrying Excalidraw's own block IDs.
 */
export function isDrawingNote(path: string, frontmatter?: Readonly<Record<string, unknown>> | null): boolean {
  return /\.excalidraw\.md$/i.test(path) || (!!frontmatter && "excalidraw-plugin" in frontmatter);
}
