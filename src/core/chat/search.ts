/** Small pure helpers behind the read tools: note search, note excerpts, the Standing summary, stat matching. */

import { splitFrontmatter } from "../events/notes";
import type { OverviewNode, OverviewStat, OverviewSubject } from "../stats/overview";
import { noteTitle } from "./text";

export interface SearchBlock {
  text: string;
  headingPath: readonly string[];
}
export interface SearchDoc {
  path: string;
  blocks: readonly SearchBlock[];
}
export interface SearchHit {
  path: string;
  title: string;
  heading: string;
  snippet: string;
}

const STOP = new Set(["der", "die", "das", "den", "dem", "des", "ein", "eine", "einer", "und", "oder", "von", "zu", "zum", "zur", "im", "in", "am", "an", "auf", "mit", "für", "fuer", "was", "wie", "the", "and", "of", "ist", "sind"]);

/** Lowercase, NFC, ä → ae …: "Prozessverständnis" finds "prozessverstaendnis". */
export function fold(s: string): string {
  return s.normalize("NFC").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
}

export function queryTokens(q: string): string[] {
  const words = fold(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !STOP.has(w));
  return [...new Set(words)];
}

/** Best block per note, best notes first. A note must hit at least half of the query words. */
export function searchNotes(query: string, docs: Iterable<SearchDoc>, limit = 6): SearchHit[] {
  const tokens = queryTokens(query);
  if (!tokens.length) return [];
  const need = Math.ceil(tokens.length / 2);
  const hits: { hit: SearchHit; score: number }[] = [];
  for (const d of docs) {
    const path = fold(d.path);
    const pathHits = new Set(tokens.filter((t) => path.includes(t)));
    let best: { b: SearchBlock | null; score: number; words: number } = { b: null, score: 0, words: pathHits.size };
    for (const b of d.blocks) {
      const text = fold(b.text);
      const head = fold(b.headingPath.join(" "));
      let score = pathHits.size * 2;
      const words = new Set(pathHits);
      for (const t of tokens) {
        if (head.includes(t)) {
          score += 2;
          words.add(t);
        }
        if (text.includes(t)) {
          score += 3;
          words.add(t);
        }
      }
      if (score > best.score) best = { b, score, words: words.size };
    }
    if (best.words < need || best.score === 0) continue;
    const snippet = (best.b?.text ?? "").replace(/\s+/g, " ").slice(0, 200);
    hits.push({ hit: { path: d.path, title: noteTitle(d.path), heading: best.b?.headingPath.join(" › ") ?? "", snippet }, score: best.score });
  }
  return hits.sort((a, b) => b.score - a.score || (a.hit.path < b.hit.path ? -1 : 1)).slice(0, limit).map((h) => h.hit);
}

/** The vault path meant by a path the model wrote: exact, without ".md", or a unique file name. */
export function resolveNotePath(path: string, known: readonly string[]): string | null {
  const p = path.normalize("NFC").split("#")[0].replace(/^\/+/, "").trim();
  const withMd = /\.md$/i.test(p) ? p : `${p}.md`;
  const norm = known.map((k) => ({ k, n: k.normalize("NFC") }));
  const exact = norm.find((x) => x.n === withMd);
  if (exact) return exact.k;
  const name = withMd.split("/").pop()!;
  const same = norm.filter((x) => x.n.split("/").pop() === name);
  return same.length === 1 ? same[0].k : null;
}

export const NOTE_EXCERPT_CHARS = 6000;

/** Note text for the model: no frontmatter, anchors or SR comments, optionally one section, capped. */
export function noteExcerpt(text: string, heading?: string | null, max = NOTE_EXCERPT_CHARS): { text: string; truncated: boolean; headings: string[]; headingFound: boolean } {
  const clean = splitFrontmatter(text)
    .body.replace(/<!--SR:[^>]*-->/g, "")
    .replace(/[ \t]*\^su-[a-z0-9]+[ \t]*$/gm, "")
    .replace(/\n{3,}/g, "\n\n");
  const lines = clean.split("\n");
  const headings = lines.flatMap((l) => (/^#{1,6}\s/.test(l) ? [l.replace(/^#+\s+/, "").trim()] : []));
  let body = clean;
  let headingFound = !heading;
  if (heading) {
    const want = fold(heading);
    const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && fold(l).includes(want));
    if (start >= 0) {
      headingFound = true;
      const level = /^#+/.exec(lines[start])![0].length;
      let end = lines.length;
      for (let i = start + 1; i < lines.length; i++) {
        const m = /^(#{1,6})\s/.exec(lines[i]);
        if (m && m[1].length <= level) {
          end = i;
          break;
        }
      }
      body = lines.slice(start, end).join("\n");
    }
  }
  const truncated = body.length > max;
  return { text: truncated ? body.slice(0, max) : body, truncated, headings: headings.slice(0, 30), headingFound };
}

const pct = (m: number): number => Math.round(m * 100);

function allStats(n: OverviewNode): OverviewStat[] {
  return [...n.stats, ...n.children.flatMap(allStats)];
}
function allNodes(n: OverviewNode): OverviewNode[] {
  return [n, ...n.children.flatMap(allNodes)];
}

export function findSubject(name: string, subjects: readonly OverviewSubject[]): OverviewSubject | null {
  const w = fold(name).trim();
  if (!w) return null;
  return subjects.find((s) => s.id === name || fold(s.name) === w) ?? subjects.find((s) => fold(s.name).includes(w) || w.includes(fold(s.name))) ?? subjects.find((s) => queryTokens(name).some((t) => fold(s.name).includes(t))) ?? null;
}

const row = (n: { label?: string; name?: string; mastery: number; statCount: number; due: number }) => ({ name: n.label ?? n.name, mastery_pct: pct(n.mastery), stats: n.statCount, due: n.due });
const statRow = (s: OverviewStat) => ({ id: s.id, text: s.text, mastery_pct: pct(s.mastery), new: s.isNew });
const weakest = (stats: readonly OverviewStat[], n: number) => [...stats].sort((a, b) => a.mastery - b.mastery || (a.id < b.id ? -1 : 1)).slice(0, n).map(statRow);

/** get_standing: small on purpose. Subjects → Lernbereiche/topics + the weakest stats → one topic. */
export function standingSummary(subjects: readonly OverviewSubject[], subject?: string | null, topic?: string | null): unknown {
  const visible = subjects.filter((s) => s.statCount > 0);
  if (!subject && !topic) return { subjects: visible.map(row), note: visible.length ? undefined : "No accepted stats yet." };
  const pool = subject ? [findSubject(subject, subjects)].filter((s): s is OverviewSubject => !!s) : visible;
  if (subject && !pool.length) return { error: `No subject matches "${subject}".`, subjects: subjects.map((s) => s.name) };
  if (topic) {
    const tokens = queryTokens(topic);
    const nodes = pool.flatMap((s) => s.areas.flatMap(allNodes).map((n) => ({ s, n })));
    const hit = nodes.find(({ n }) => fold(n.label) === fold(topic)) ?? nodes.find(({ n }) => tokens.length > 0 && tokens.every((t) => fold(n.label).includes(t)));
    if (hit) {
      const stats = allStats(hit.n);
      return { subject: hit.s.name, topic: row(hit.n), subtopics: hit.n.children.slice(0, 12).map(row), weakest_stats: weakest(stats, 8) };
    }
    if (!subject) return { error: `No topic matches "${topic}".`, subjects: visible.map((s) => s.name) };
  }
  const s = pool[0];
  const rows = s.areas.flatMap((a) => (s.areas.length === 1 ? a.children : [a])).filter((n) => n.statCount > 0);
  return { subject: row(s), topics: rows.slice(0, 16).map(row), more_topics: Math.max(0, rows.length - 16), weakest_stats: weakest(s.areas.flatMap(allStats), 6) };
}

/** Stats of a topic name for create_focus: a node's stats, else stats whose text has the words. Weakest first. */
export function statsForTopic(topic: string, subjects: readonly OverviewSubject[], subject?: string | null): OverviewStat[] {
  const pool = subject ? subjects.filter((s) => s === findSubject(subject, subjects)) : subjects;
  const tokens = queryTokens(topic);
  if (!tokens.length) return [];
  const nodes = pool.flatMap((s) => s.areas.flatMap(allNodes));
  const node = nodes.find((n) => fold(n.label) === fold(topic)) ?? nodes.find((n) => tokens.every((t) => fold(n.label).includes(t)));
  const stats = node ? allStats(node) : pool.flatMap((s) => s.areas.flatMap(allStats)).filter((s) => tokens.every((t) => fold(s.text).includes(t)));
  return [...stats].sort((a, b) => a.mastery - b.mastery || (a.id < b.id ? -1 : 1));
}

export function statsByIds(ids: readonly string[], subjects: readonly OverviewSubject[]): OverviewStat[] {
  const want = new Set(ids);
  return subjects.flatMap((s) => s.areas.flatMap(allStats)).filter((s) => want.has(s.id));
}
