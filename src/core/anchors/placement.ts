// Where an anchor ID goes in the Markdown text (plan §3.1, measured in spike 2, docs/spikes.md):
// - paragraph: ` ^su-xxxxxx` at the end of its last line
// - list item: ` ^su-xxxxxx` at the end of the item's own line (`listItems[].id` then carries it)
// - table / callout / quote: `^su-xxxxxx` on its own line after the block, with a blank line before it AND after it
//   (or end of file). Without the blank line before, the marker is swallowed by the block (lazy callout continuation,
//   extra table row); without the blank line after, Obsidian parses marker + next line as a paragraph and indexes
//   nothing.
// Pure code, unit-tested in tests/anchors.

import { hashText } from "../scan/hash";
import { findAnchorInLine, findBlockIdInLine, isAnchorId } from "./anchor-id";
// Value import of a pure function; blocks.ts only imports types from this file, so there is no runtime cycle.
import { normalizeBlockText } from "../scan/blocks";

export type AnchorBlockKind = "paragraph" | "listItem" | "table" | "callout" | "blockquote";

/** A block in the note, by 0-based inclusive line numbers (as in Obsidian's `metadataCache` positions). */
export interface AnchorTarget {
  kind: AnchorBlockKind;
  startLine: number;
  /** Last line of the block. For a list item, the item's own line is `startLine`; `endLine` is ignored. */
  endLine: number;
  /**
   * Text hash of the block when it was scanned (`Block.hash`). When given, the lines are checked against it right
   * before writing: line numbers from a scan can be outdated (debounce, a sync that just landed), and writing at
   * shifted lines would put the marker on a heading or into a table.
   */
  hash?: string;
}

export function placementFor(kind: AnchorBlockKind): "inline" | "ownLine" {
  return kind === "paragraph" || kind === "listItem" ? "inline" : "ownLine";
}

/** Maps an Obsidian `SectionCache.type` to an anchorable kind (`list` sections are anchored per item). */
export function kindForSection(type: string): AnchorBlockKind | null {
  switch (type) {
    case "paragraph":
    case "table":
    case "callout":
    case "blockquote":
      return type;
    default:
      return null;
  }
}

export class AnchorPlacementError extends Error {}

/** The target lines no longer hold the scanned block (the note changed since the scan). */
export class StaleAnchorTargetError extends AnchorPlacementError {}

/**
 * Returns `text` with the anchor `id` written for `target`. Keeps the file's line ending style. Throws
 * AnchorPlacementError if the target line already has an anchor or the lines are out of range.
 */
export function insertAnchor(text: string, target: AnchorTarget, id: string): string {
  if (!isAnchorId(id)) throw new AnchorPlacementError(`not a Studied.u anchor ID: "${id}"`);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const markerLine = target.kind === "listItem" ? target.startLine : target.endLine;
  if (target.startLine < 0 || markerLine >= lines.length || markerLine < target.startLine) {
    throw new AnchorPlacementError(`lines ${target.startLine}-${markerLine} are outside the note`);
  }
  if (target.hash !== undefined) {
    const end = target.kind === "listItem" ? Math.max(target.startLine, target.endLine) : target.endLine;
    const now = hashText(normalizeBlockText(lines.slice(target.startLine, end + 1), target.kind));
    if (now !== target.hash) throw new StaleAnchorTargetError(`lines ${target.startLine}-${end} changed since the scan`);
  }

  if (placementFor(target.kind) === "inline") {
    const line = lines[markerLine] ?? "";
    // Any block ID counts: Obsidian only uses the last one, so a second ID would break links to the user's own.
    const has = findBlockIdInLine(line);
    if (has) throw new AnchorPlacementError(`line ${markerLine} already has the block ID ^${has.id}`);
    lines[markerLine] = `${line.replace(/[ \t]+$/, "")} ^${id}`;
    return lines.join(eol);
  }

  const after = lines[markerLine + 1];
  const afterThat = lines[markerLine + 2];
  if (after !== undefined && after.trim() === "" && afterThat !== undefined && findBlockIdInLine(afterThat)?.ownLine) {
    throw new AnchorPlacementError(`the block ending on line ${markerLine} already has an anchor`);
  }
  const insert = ["", `^${id}`];
  // A blank line must follow the marker unless the file ends there (a trailing "" from a final newline counts).
  const rest = lines.slice(markerLine + 1);
  const restStartsBlank = rest.length === 0 || (rest[0] ?? "").trim() === "";
  if (!restStartsBlank) insert.push("");
  lines.splice(markerLine + 1, 0, ...insert);
  return lines.join(eol);
}

/**
 * Returns `text` with the anchor `oldId` on line `line` (0-based) replaced by `newId`. Used when a paragraph was copied
 * and the copy must get its own ID (plan §3.3). Throws AnchorPlacementError if that line has no such marker.
 */
export function replaceAnchor(text: string, line: number, oldId: string, newId: string): string {
  if (!isAnchorId(newId)) throw new AnchorPlacementError(`not a Studied.u anchor ID: "${newId}"`);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const current = lines[line];
  const m = current === undefined ? null : findAnchorInLine(current);
  if (current === undefined || !m || m.id !== oldId) throw new AnchorPlacementError(`line ${line} has no anchor ^${oldId}`);
  lines[line] = `${current.slice(0, m.from)}${m.ownLine ? "" : " "}^${newId}`;
  return lines.join(eol);
}
