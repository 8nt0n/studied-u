// Spaced Repetition plugin cards inside notes (obsidian-spaced-repetition, settings of this vault):
// - only notes tagged `#flashcards…` (inline tag anywhere, or frontmatter `tags`)
// - `Q::A` (single line), `Q:::A` (single line, reversed = two siblings)
// - `?` / `??` alone on a line: multi-line card (question = lines above since the last blank line, answer = lines below
//   up to the next blank line; `??` = reversed)
// - a paragraph with `==highlights==` (convertHighlightsToClozes): one cloze card, one sibling per highlight
//   (pattern `==[123;;]answer[;;hint]==`)
// - schedules: `<!--SR:!YYYY-MM-DD,interval,ease!…-->` one entry per sibling, on the card's last line or on its own line
//   right below it
// - deck = the last `#flashcards/…` tag above the card (else the note's first one)
// Pure code; used by the block scanner (to skip cards during extraction) and the card importer.

export interface SrSchedule {
  /** Local date "YYYY-MM-DD" the card is due. */
  due: string;
  /** Days. */
  interval: number;
  /** SR ease, 130–… (default 250). */
  ease: number;
}

export type SrCardKind = "single" | "singleReversed" | "multi" | "multiReversed" | "cloze";

export interface SrCard {
  kind: SrCardKind;
  /** 0-based inclusive line range of the card in the note, including its SR comment. */
  startLine: number;
  endLine: number;
  /** Markdown, trimmed. For a cloze card: the paragraph with each highlight replaced by `[...]`. */
  question: string;
  /** Markdown, trimmed, without SR comments. For a cloze card: the paragraph without the `==` markers. */
  answer: string;
  /** "flashcards/Informatik-Systeme-LK/…" (tag without "#"), or null if only a frontmatter tag without deck. */
  deck: string | null;
  /** One per sibling as in the SR comment (empty = never reviewed). */
  schedules: SrSchedule[];
  /** Cloze gaps in order (answers; hint after `;;` dropped). Empty for other kinds. */
  clozes: { answer: string; hint?: string }[];
  /** Raw paragraph text for cloze cards (with `==` markers, without SR comments). */
  clozeText?: string;
}

export interface SrNote {
  isFlashcardNote: boolean;
  /** Inline flashcard tags with their line. */
  tags: { line: number; tag: string }[];
  cards: SrCard[];
}

export interface SrParseOptions {
  /** Tags from the frontmatter (with or without "#"), e.g. from Obsidian's metadataCache. Read from the text if absent. */
  frontmatterTags?: readonly string[];
  /** Flashcard tags (SR setting `flashcardTags`), without "#". Default ["flashcards"]. */
  flashcardTags?: readonly string[];
}

export const SR_COMMENT_RE = /<!--SR:((?:!\d{4}-\d{2}-\d{2},\d+,\d+)+)-->/;
const SR_COMMENT_G = /\s*<!--SR:(?:!\d{4}-\d{2}-\d{2},\d+,\d+)+-->/g;
const CLOZE_RE = /==([^=\n]+?)==/g;
const FENCE_RE = /^\s*(```|~~~)/;

export function parseSrSchedules(comment: string): SrSchedule[] {
  const m = SR_COMMENT_RE.exec(comment);
  if (!m?.[1]) return [];
  return m[1]
    .split("!")
    .filter(Boolean)
    .map((part) => {
      const [due = "", interval = "0", ease = "250"] = part.split(",");
      return { due, interval: Number(interval), ease: Number(ease) };
    });
}

export const stripSrComments = (s: string): string => s.replace(SR_COMMENT_G, "");
const isSrOnly = (line: string) => line.trim() !== "" && stripSrComments(line).trim() === "";

function tagRegex(tags: readonly string[]): RegExp {
  const alt = tags.map((t) => t.replace(/^#/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return new RegExp(`(?:^|\\s)#((?:${alt})(?:/[^\\s#]+)?)(?=\\s|$)`, "g");
}

/** Line range of a leading YAML frontmatter block (inclusive), or null. */
export function frontmatterRange(lines: readonly string[]): { start: number; end: number } | null {
  if (lines[0]?.trim() !== "---") return null;
  for (let i = 1; i < lines.length; i++) if (lines[i]!.trim() === "---") return { start: 0, end: i };
  return null;
}

function frontmatterTagsFromText(lines: readonly string[], fm: { start: number; end: number } | null): string[] {
  if (!fm) return [];
  const out: string[] = [];
  let inTags = false;
  for (let i = fm.start + 1; i < fm.end; i++) {
    const line = lines[i]!;
    const key = /^(\w[\w-]*):\s*(.*)$/.exec(line);
    if (key) {
      inTags = key[1] === "tags" || key[1] === "tag";
      if (inTags && key[2]) out.push(...key[2].replace(/[[\]]/g, "").split(/[,\s]+/));
    } else if (inTags) {
      const item = /^\s*-\s*(.+)$/.exec(line);
      if (item?.[1]) out.push(item[1]);
    }
  }
  return out.map((t) => t.trim().replace(/^["']|["']$/g, "").replace(/^#/, "")).filter(Boolean);
}

interface Chunk {
  start: number;
  end: number;
}

/** Blank-line separated chunks outside frontmatter; blank lines inside code fences don't split. */
function chunksOf(lines: readonly string[], from: number): { chunks: Chunk[]; inFence: boolean[] } {
  const chunks: Chunk[] = [];
  const inFence: boolean[] = new Array<boolean>(lines.length).fill(false);
  let fence = false;
  let start = -1;
  for (let i = from; i < lines.length; i++) {
    const line = lines[i]!;
    const isFenceLine = FENCE_RE.test(line);
    inFence[i] = fence || isFenceLine;
    if (isFenceLine) fence = !fence;
    if (line.trim() === "" && !inFence[i]) {
      if (start >= 0) chunks.push({ start, end: i - 1 });
      start = -1;
    } else if (start < 0) start = i;
  }
  if (start >= 0) chunks.push({ start, end: lines.length - 1 });
  return { chunks, inFence };
}

function parseCloze(inner: string): { answer: string; hint?: string } {
  const parts = inner.replace(/^\d+;;/, "").split(";;");
  const answer = (parts[0] ?? "").trim();
  const hint = parts[1]?.trim();
  return hint ? { answer, hint } : { answer };
}

export function parseSrNote(text: string, opts: SrParseOptions = {}): SrNote {
  const lines = text.split(/\r?\n/);
  const flashTags = opts.flashcardTags ?? ["flashcards"];
  const fm = frontmatterRange(lines);
  const bodyStart = fm ? fm.end + 1 : 0;
  const { chunks, inFence } = chunksOf(lines, bodyStart);

  const tagRe = tagRegex(flashTags);
  const tags: { line: number; tag: string }[] = [];
  for (let i = bodyStart; i < lines.length; i++) {
    if (inFence[i]) continue;
    for (const m of lines[i]!.matchAll(tagRe)) tags.push({ line: i, tag: m[1]! });
  }
  const isFlashTag = (t: string) => flashTags.some((f) => t === f || t.startsWith(f + "/"));
  const fmTags = (opts.frontmatterTags ?? frontmatterTagsFromText(lines, fm)).map((t) => t.replace(/^#/, "")).filter(isFlashTag);
  const isFlashcardNote = tags.length > 0 || fmTags.length > 0;
  if (!isFlashcardNote) return { isFlashcardNote, tags, cards: [] };

  const deckFor = (line: number): string | null => {
    let deck: string | null = null;
    for (const t of tags) if (t.line <= line) deck = t.tag;
    return deck ?? tags[0]?.tag ?? fmTags[0] ?? null;
  };
  const isTagOnly = (line: string) => line.trim() !== "" && line.replace(tagRe, "").trim() === "";

  const cards: SrCard[] = [];
  for (const chunk of chunks) {
    let sep = -1;
    for (let i = chunk.start; i <= chunk.end; i++) {
      const t = lines[i]!.trim();
      if (!inFence[i] && (t === "?" || t === "??")) {
        sep = i;
        break;
      }
    }

    if (sep >= 0) {
      let qStart = chunk.start;
      while (qStart < sep && isTagOnly(lines[qStart]!)) qStart++;
      const question = lines.slice(qStart, sep).join("\n").trim();
      const answerLines = lines.slice(sep + 1, chunk.end + 1);
      const comment = answerLines.find((l) => SR_COMMENT_RE.test(l)) ?? "";
      const answer = stripSrComments(answerLines.filter((l) => !isSrOnly(l)).join("\n")).trim();
      if (question && answer) {
        cards.push({
          kind: lines[sep]!.trim() === "??" ? "multiReversed" : "multi",
          startLine: qStart,
          endLine: chunk.end,
          question,
          answer,
          deck: deckFor(qStart),
          schedules: parseSrSchedules(comment),
          clozes: [],
        });
      }
      continue;
    }

    let singles = 0;
    for (let i = chunk.start; i <= chunk.end; i++) {
      const line = lines[i]!;
      if (inFence[i] || isTagOnly(line) || isSrOnly(line)) continue;
      const reversed = line.includes(":::");
      const sepStr = reversed ? ":::" : "::";
      const at = line.indexOf(sepStr);
      if (at < 0) continue;
      const question = line.slice(0, at).trim();
      const answer = stripSrComments(line.slice(at + sepStr.length)).trim();
      if (!question || !answer) continue;
      singles++;
      let endLine = i;
      let comment = SR_COMMENT_RE.test(line) ? line : "";
      const next = lines[i + 1];
      if (!comment && i + 1 <= chunk.end && next !== undefined && isSrOnly(next)) {
        comment = next;
        endLine = i + 1;
      }
      cards.push({
        kind: reversed ? "singleReversed" : "single",
        startLine: i,
        endLine,
        question,
        answer,
        deck: deckFor(i),
        schedules: parseSrSchedules(comment),
        clozes: [],
      });
    }
    if (singles > 0) continue;

    let cStart = chunk.start;
    while (cStart <= chunk.end && isTagOnly(lines[cStart]!)) cStart++;
    if (cStart > chunk.end) continue;
    const body = lines.slice(cStart, chunk.end + 1);
    const clozeText = stripSrComments(body.filter((l) => !isSrOnly(l)).join("\n")).trim();
    // Highlights inside code fences or inline code are not clozes.
    const searchable = body.map((l, k) => (inFence[cStart + k] ? "" : l.replace(/`[^`]*`/g, ""))).join("\n");
    const found = [...searchable.matchAll(CLOZE_RE)];
    if (found.length === 0) continue;
    const comment = body.find((l) => SR_COMMENT_RE.test(l)) ?? "";
    cards.push({
      kind: "cloze",
      startLine: cStart,
      endLine: chunk.end,
      question: clozeText.replace(CLOZE_RE, "[...]"),
      answer: clozeText.replace(CLOZE_RE, (_m, inner: string) => parseCloze(inner).answer),
      deck: deckFor(cStart),
      schedules: parseSrSchedules(comment),
      clozes: found.map((m) => parseCloze(m[1]!)),
      clozeText,
    });
  }
  return { isFlashcardNote, tags, cards };
}
