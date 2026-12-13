// Maintenance (plan §3.1): remove every Studied.u anchor from a note. Strips inline " ^su-xxxxxx" markers and
// own-line "^su-xxxxxx" markers together with the blank line placement.ts put before them (the blank line after
// is kept: a table/callout is followed by a blank line or the end of the file anyway). Other block IDs are untouched.

import { findAnchorInLine, isAnchorId } from "./anchor-id";

export interface StripResult {
  text: string;
  /** Number of markers removed. */
  count: number;
  ids: string[];
}

export function stripAnchors(text: string): StripResult {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  const ids: string[] = [];
  let inFence: string | null = null;
  for (const line of lines) {
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      if (inFence === null) inFence = fence[1]!;
      else if (fence[1] === inFence) inFence = null;
      out.push(line);
      continue;
    }
    const m = inFence === null ? findAnchorInLine(line) : null;
    if (!m || !isAnchorId(m.id)) {
      out.push(line);
      continue;
    }
    ids.push(m.id);
    if (m.ownLine) {
      if (out.length && (out[out.length - 1] ?? "").trim() === "") out.pop();
      continue;
    }
    out.push(line.slice(0, m.from));
  }
  return { text: out.join(eol), count: ids.length, ids };
}
