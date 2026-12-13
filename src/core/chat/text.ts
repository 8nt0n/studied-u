/**
 * Answer text → what the chat shows: paragraphs, bullets, headings with **bold**, `code` and note links. Own small
 * parser instead of Obsidian's renderer: a [[link]] must be a plain tap target, and the preview has no renderer.
 */

export type ChatSpan =
  | { t: "text"; text: string }
  | { t: "bold"; text: string }
  | { t: "code"; text: string }
  | { t: "math"; tex: string; display: boolean }
  | { t: "link"; text: string; path: string };

export interface ChatLine {
  type: "p" | "li" | "h";
  spans: ChatSpan[];
}

// Groups: wiki link, Markdown link, bold, code, $$display$$, $inline$. A $ needs text right inside it and no word right
// outside it, so "5$ und 10$" stays text. "No word before it" is checked in parseSpans(): iOS before 16.4 can't parse
// lookbehinds.
const INLINE = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]|\[([^\]\n]+)\]\(([^)\n]+\.md(?:#[^)\n]*)?)\)|\*\*([^*\n]+)\*\*|`([^`\n]+)`|\$\$([^\n]+?)\$\$|\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?![\w$])/g;

export function noteTitle(path: string): string {
  return (path.split("#")[0]!.split("/").pop() ?? path).replace(/\.md$/i, "");
}

export function parseSpans(line: string): ChatSpan[] {
  const out: ChatSpan[] = [];
  const re = new RegExp(INLINE); // its own lastIndex
  let pos = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const at = m.index;
    if (m[8] !== undefined && /[\\\w$]/.test(line.charAt(at - 1))) {
      re.lastIndex = at + 1; // a $ right after a word, a backslash or another $: not maths
      continue;
    }
    if (at > pos) out.push({ t: "text", text: line.slice(pos, at) });
    if (m[1]) out.push({ t: "link", path: m[1].trim(), text: (m[2] ?? noteTitle(m[1])).trim() });
    else if (m[3] && m[4]) out.push({ t: "link", path: decodeURI(m[4]).trim(), text: m[3].trim() });
    else if (m[5]) out.push({ t: "bold", text: m[5] });
    else if (m[7]) out.push({ t: "math", tex: m[7].trim(), display: true });
    else if (m[8]) out.push({ t: "math", tex: m[8].trim(), display: false });
    else out.push({ t: "code", text: m[6] ?? "" });
    pos = at + m[0].length;
  }
  if (pos < line.length) out.push({ t: "text", text: line.slice(pos) });
  return out;
}

/** All formula spellings models use → $…$ / $$…$$ on one line. */
function normalizeMath(text: string): string {
  return text
    .replace(/\$\$\s*\n([\s\S]+?)\n\s*\$\$/g, (_, t: string) => `$$${t.replace(/\s*\n\s*/g, " ")}$$`)
    .replace(/\\\[\s*([\s\S]+?)\s*\\\]/g, (_, t: string) => `$$${t.replace(/\s*\n\s*/g, " ")}$$`)
    .replace(/\\\(\s*([^\n]+?)\s*\\\)/g, (_, t: string) => `$${t}$`);
}

export function parseChatText(text: string): ChatLine[] {
  const out: ChatLine[] = [];
  for (const raw of normalizeMath(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const li = /^(?:[-*+•]|\d+[.)])\s+(.*)$/.exec(line);
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    if (li) out.push({ type: "li", spans: parseSpans(li[1]!) });
    else if (h) out.push({ type: "h", spans: parseSpans(h[1]!) });
    else out.push({ type: "p", spans: parseSpans(line) });
  }
  return out;
}

/** Note links in an answer, without #heading parts. */
export function linkedPaths(text: string): string[] {
  const paths = parseChatText(text).flatMap((l) => l.spans.flatMap((s) => (s.t === "link" ? [s.path.split("#")[0]!] : [])));
  return [...new Set(paths)];
}
