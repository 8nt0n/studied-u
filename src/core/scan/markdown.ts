// Section info in the shape of Obsidian's metadataCache (sections, listItems, headings), 0-based lines.
// `approximateSections` is a small Markdown splitter that approximates what Obsidian indexes. The plugin uses the real
// metadataCache (src/obsidian/scanner.ts); this one is for tests and PC-side scripts.

import { frontmatterRange } from "./sr-cards";

export interface SectionInfo {
  /** Obsidian `SectionCache.type`: paragraph, heading, list, table, callout, blockquote, code, yaml, html, math, … */
  type: string;
  startLine: number;
  endLine: number;
  /** Block ID if Obsidian indexed one for this section. */
  id?: string;
}

export interface ListItemInfo {
  startLine: number;
  endLine: number;
  /** Line of the parent item; negative = top level (as in Obsidian's `ListItemCache.parent`). */
  parent: number;
  id?: string;
}

export interface HeadingInfo {
  line: number;
  level: number;
  heading: string;
}

export interface NoteStructure {
  sections: SectionInfo[];
  listItems: ListItemInfo[];
  headings: HeadingInfo[];
}

const LIST_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE_RE = /^\s*(```|~~~)/;
const HR_RE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

export function approximateSections(text: string): NoteStructure {
  const lines = text.split(/\r?\n/);
  const sections: SectionInfo[] = [];
  const listItems: ListItemInfo[] = [];
  const headings: HeadingInfo[] = [];
  const fm = frontmatterRange(lines);
  let i = 0;
  if (fm) {
    sections.push({ type: "yaml", startLine: fm.start, endLine: fm.end });
    i = fm.end + 1;
  }
  const blank = (k: number) => (lines[k] ?? "").trim() === "";

  while (i < lines.length) {
    const line = lines[i]!;
    if (blank(i)) {
      i++;
      continue;
    }
    if (FENCE_RE.test(line)) {
      const marker = FENCE_RE.exec(line)![1]!;
      let j = i + 1;
      while (j < lines.length && !lines[j]!.trim().startsWith(marker)) j++;
      sections.push({ type: "code", startLine: i, endLine: Math.min(j, lines.length - 1) });
      i = j + 1;
      continue;
    }
    const h = HEADING_RE.exec(line);
    if (h) {
      headings.push({ line: i, level: h[1]!.length, heading: h[2]! });
      sections.push({ type: "heading", startLine: i, endLine: i });
      i++;
      continue;
    }
    if (HR_RE.test(line)) {
      sections.push({ type: "thematicBreak", startLine: i, endLine: i });
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      let j = i;
      // Lazy continuation: non-blank lines after a quote line belong to it.
      // A heading, fence or rule interrupts it (as in CommonMark / Obsidian).
      while (j + 1 < lines.length && !blank(j + 1) && !HEADING_RE.test(lines[j + 1]!) && !FENCE_RE.test(lines[j + 1]!) && !HR_RE.test(lines[j + 1]!)) j++;
      sections.push({ type: /^\s*>\s*\[!/.test(line) ? "callout" : "blockquote", startLine: i, endLine: j });
      i = j + 1;
      continue;
    }
    if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      let j = i;
      while (j + 1 < lines.length && /^\s*\|/.test(lines[j + 1]!)) j++;
      sections.push({ type: "table", startLine: i, endLine: j });
      i = j + 1;
      continue;
    }
    if (LIST_RE.test(line)) {
      const start = i;
      const stack: { indent: number; line: number }[] = [];
      let j = i;
      let current: ListItemInfo | null = null;
      while (j < lines.length) {
        const l = lines[j]!;
        if (blank(j)) {
          // A blank line ends the list unless an indented item/line follows.
          if (j + 1 < lines.length && /^\s+\S/.test(lines[j + 1]!) && !blank(j + 1)) {
            j++;
            continue;
          }
          break;
        }
        const m = LIST_RE.exec(l);
        if (m) {
          const indent = m[1]!.replace(/\t/g, "    ").length;
          while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop();
          const parent = stack.length ? stack[stack.length - 1]!.line : -(start + 1);
          current = { startLine: j, endLine: j, parent };
          listItems.push(current);
          stack.push({ indent, line: j });
        } else if (HEADING_RE.test(l) || FENCE_RE.test(l)) {
          break;
        } else if (current) {
          current.endLine = j;
        }
        j++;
      }
      let end = j - 1;
      while (end > start && blank(end)) end--;
      sections.push({ type: "list", startLine: start, endLine: end });
      i = end + 1;
      continue;
    }
    let j = i;
    while (j + 1 < lines.length && !blank(j + 1)) {
      const next = lines[j + 1]!;
      if (HEADING_RE.test(next) || FENCE_RE.test(next) || LIST_RE.test(next) || /^\s*>/.test(next) || HR_RE.test(next)) break;
      j++;
    }
    sections.push({ type: "paragraph", startLine: i, endLine: j });
    i = j + 1;
  }
  // Obsidian puts a block ID ending a paragraph on the section.
  for (const s of sections) {
    const m = /\s\^([A-Za-z0-9-]+)\s*$/.exec(" " + (lines[s.endLine] ?? ""));
    if (m && s.type === "paragraph") s.id = m[1];
  }
  for (const li of listItems) {
    const m = /\s\^([A-Za-z0-9-]+)\s*$/.exec(" " + (lines[li.startLine] ?? ""));
    if (m) li.id = m[1];
  }
  return { sections, listItems, headings };
}
