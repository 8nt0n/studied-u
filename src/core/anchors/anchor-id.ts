// Studied.u anchor IDs (plan §3.1): Obsidian block IDs of the form `^su-xxxxxx` that tie stats to note text.
// Pure code (no `obsidian`/CodeMirror imports) so it is unit-tested in tests/anchors.

export const ANCHOR_PREFIX = "su-";
export const ANCHOR_ID_LENGTH = 6;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** A bare anchor ID, e.g. `su-k3x9qa` (without the caret). */
export const ANCHOR_ID_RE = /^su-[a-z0-9]{6}$/;

/**
 * An anchor marker at the end of a line: optional whitespace before it (captured, it is hidden too), the caret, the
 * ID, optional trailing whitespace. Matches both inline markers (`Text ^su-k3x9qa`) and own-line markers
 * (`^su-k3x9qa`). Group 1 = the ID.
 */
export const ANCHOR_MARKER_RE = /(?:^|[ \t]+)\^(su-[a-z0-9]{6})[ \t]*$/;

export function isAnchorId(id: string): boolean {
  return ANCHOR_ID_RE.test(id);
}

/**
 * New random ID. `taken` (IDs already used, e.g. the file's `metadataCache` blocks) is avoided; IDs only need to be
 * unique per note for Obsidian, but stats address them vault-wide, so callers should pass every known ID.
 */
export function generateAnchorId(random: () => number = Math.random, taken: ReadonlySet<string> = new Set()): string {
  for (let attempt = 0; attempt < 1000; attempt++) {
    let id = ANCHOR_PREFIX;
    for (let i = 0; i < ANCHOR_ID_LENGTH; i++) id += ALPHABET[Math.floor(random() * ALPHABET.length) % ALPHABET.length];
    if (!taken.has(id)) return id;
  }
  throw new Error("[studied-u] could not generate a free anchor ID");
}

export interface AnchorMatch {
  id: string;
  /** Start of the hidden range in the line (the whitespace before the caret, or the caret on an own-line marker). */
  from: number;
  /** End of the line text that belongs to the marker. */
  to: number;
  /** True when the whole line is just the marker (tables, callouts, quotes). */
  ownLine: boolean;
}

/** Finds a Studied.u anchor marker at the end of one line of Markdown. */
export function findAnchorInLine(line: string): AnchorMatch | null {
  const m = ANCHOR_MARKER_RE.exec(line);
  if (!m || m[1] === undefined) return null;
  const from = m.index;
  return { id: m[1], from, to: line.length, ownLine: line.slice(0, from).trim() === "" };
}

/**
 * Any Obsidian block ID at the end of a line (` ^my-id`, `^su-k3x9qa`, Excalidraw element IDs). Obsidian only uses the
 * LAST one, so a block that already has a foreign ID must never get a second one (its links/embeds would break).
 */
export const BLOCK_ID_MARKER_RE = /(?:^|[ \t]+)\^([A-Za-z0-9-]+)[ \t]*$/;

/** Finds any block ID (Studied.u or not) at the end of one line of Markdown. */
export function findBlockIdInLine(line: string): AnchorMatch | null {
  const m = BLOCK_ID_MARKER_RE.exec(line);
  if (!m || m[1] === undefined) return null;
  return { id: m[1], from: m.index, to: line.length, ownLine: line.slice(0, m.index).trim() === "" };
}

/** Line text without block IDs at its end (several in a row, e.g. ` ^my-id ^su-k3x9qa`, are all removed). */
export function stripBlockIds(line: string): string {
  let out = line;
  for (let m = findBlockIdInLine(out); m; m = findBlockIdInLine(out)) out = out.slice(0, m.from);
  return out;
}
