// The three AI jobs that turn notes into stats (plan §3.3, §3.4, §9.2): prompt building, chunking and response
// mapping are pure; `run*` call the router. Prompts: src/core/prompts/.

import type { AIRouter, RoutedResult } from "../ai/router";
import type { AtomicStat } from "../model/stat";
import { CONSOLIDATE_SCHEMA, CONSOLIDATE_SYSTEM, type ConsolidateResponse } from "../prompts/consolidate-stats";
import { EXTRACT_SCHEMA, EXTRACT_SYSTEM, type ExtractResponse } from "../prompts/extract-stats";
import { GROUP_SCHEMA, GROUP_SYSTEM, type GroupResponse } from "../prompts/group-topics";
import { VERIFY_SCHEMA, VERIFY_SYSTEM, type VerifyResponse } from "../prompts/verify-stat";
import type { Block } from "../scan/blocks";
import type { ProposedCardLink, ProposedStat } from "./inbox";
import { cleanTopicPath } from "./topics";
import { contentLang, systemIn } from "../i18n/ai";

/** A job run failed (all providers); `result` has the attempts. */
export class AiJobError extends Error {
  constructor(
    readonly job: string,
    readonly result: RoutedResult<unknown>,
  ) {
    super(`[studied-u] ${job} failed: ${result.ok ? "?" : `${result.reason}: ${result.detail}`}`);
  }

  /** For the job queue: only transient HTTP trouble with a provider that was actually called is worth a retry. */
  get retryable(): boolean {
    return !this.result.ok && this.result.reason === "http" && this.result.attempts.some((a) => a.outcome !== "skipped");
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Extraction

export interface ExtractCard {
  key: string;
  question: string;
  answer: string;
}

export interface ExtractNoteInput {
  file: string;
  /** Display names. */
  subject: string;
  area: string | null;
  /** Candidate blocks (no flashcards), in note order. */
  blocks: readonly Block[];
  /** Heading outline (outermost first per line); default: derived from all blocks' heading paths. */
  outline?: readonly string[];
  /** Stats that already exist for this note (active/check). */
  existing: readonly (Pick<AtomicStat, "id" | "text"> & Partial<Pick<AtomicStat, "tier">>)[];
  cards: readonly ExtractCard[];
}

export interface ExtractOptions {
  /** Max characters of block text per request; longer notes are split. Default 24000. */
  maxChunkChars?: number;
  /** Longer block texts are cut (big tables). Default 1500. */
  maxBlockChars?: number;
  subjectId?: string;
  /** DeepSeek's thinking mode for the extraction request (measured in docs/extraction-eval.md). */
  thinking?: boolean;
  /** Second pass over the note's proposals + core limit (the pipeline's default, see `consolidateRun`). */
  consolidate?: boolean;
}

export const DEFAULT_MAX_CHUNK_CHARS = 24_000;
const MAX_CARD_CHARS = 300;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Splits blocks into chunks of at most `maxChars` block text (a single longer block gets its own chunk). */
export function chunkBlocks<B extends { text: string }>(blocks: readonly B[], maxChars: number, maxBlockChars = 1500): B[][] {
  const chunks: B[][] = [];
  let cur: B[] = [];
  let size = 0;
  for (const b of blocks) {
    const n = Math.min(b.text.length, maxBlockChars) + 12;
    if (cur.length && size + n > maxChars) {
      chunks.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(b);
    size += n;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

/** Distinct heading paths in order, indented by level ("Auftrag 1", "  Auftrag 1.2 (Pflicht)"). */
export function outlineFromBlocks(blocks: readonly Block[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const b of blocks)
    b.headingPath.forEach((h, i) => {
      const key = b.headingPath.slice(0, i + 1).join("\u0000");
      if (seen.has(key)) return;
      seen.add(key);
      out.push(`${"  ".repeat(i)}${h}`);
    });
  return out;
}

export interface ExtractChunkPrompt {
  prompt: string;
  /** "b3" → block. */
  blocks: Map<string, Block>;
  /** "c2" → card key. */
  cards: Map<string, string>;
  /** "s1" → existing stat id, "p4" → stat proposed in an earlier chunk. */
  known: Map<string, { stat: string } | { block: string; index: number }>;
}

export interface EarlierProposal {
  block: string;
  index: number;
  text: string;
}

/** The user prompt of one extraction request. */
export function buildExtractPrompt(
  note: Omit<ExtractNoteInput, "blocks">,
  blocks: readonly Block[],
  earlier: readonly EarlierProposal[] = [],
  part?: { index: number; count: number },
  maxBlockChars = 1500,
): ExtractChunkPrompt {
  const L: string[] = [];
  const blockIds = new Map<string, Block>();
  const cardIds = new Map<string, string>();
  const known: ExtractChunkPrompt["known"] = new Map();
  L.push(`Note: ${note.file}`);
  L.push(`Subject: ${note.subject}`);
  L.push(`Lernbereich: ${note.area ?? "(none)"}`);
  if (part && part.count > 1) L.push(`Part ${part.index + 1} of ${part.count} of a long note (the other parts are sent separately).`);
  const outline = note.outline ?? [];
  if (outline.length) L.push("", "Heading outline:", ...outline);
  L.push("", "Existing stats:");
  let k = 0;
  for (const s of note.existing) {
    const id = `s${++k}`;
    known.set(id, { stat: s.id });
    L.push(`[${id}] ${s.text}`);
  }
  for (const e of earlier) {
    const id = `p${++k}`;
    known.set(id, { block: e.block, index: e.index });
    L.push(`[${id}] ${e.text}`);
  }
  if (k === 0) L.push("(none)");
  L.push("", "Blocks:");
  let heading: string | null = null;
  blocks.forEach((b, i) => {
    const h = b.headingPath.join(" › ");
    if (h !== heading) {
      L.push(`## ${h || "(no heading)"}`);
      heading = h;
    }
    const id = `b${i + 1}`;
    blockIds.set(id, b);
    L.push(`[${id}] ${clip(b.text, maxBlockChars)}`);
  });
  L.push("", "Flashcards:");
  if (!note.cards.length) L.push("(none)");
  note.cards.forEach((c, i) => {
    const id = `c${i + 1}`;
    cardIds.set(id, c.key);
    L.push(`[${id}] Q: ${clip(c.question.replace(/\s+/g, " "), MAX_CARD_CHARS)} | A: ${clip(c.answer.replace(/\s+/g, " "), MAX_CARD_CHARS)}`);
  });
  return { prompt: L.join("\n"), blocks: blockIds, cards: cardIds, known };
}

const STAT_START_RE = /^(Kann|Weiß|Weiss|Versteht|Kennt)(?=[\s,])/;

/** Normalizes one proposed stat text (whitespace, trailing period). */
export function cleanStatText(t: string): string {
  return t.replace(/\s+/g, " ").trim().replace(/\.$/, "");
}

export interface ChunkMapping {
  stats: Map<string, ProposedStat[]>;
  links: ProposedCardLink[];
  /** Problems found while mapping (unknown ids …), for logs and the eval. */
  warnings: string[];
}

/** Maps the model's answer for one chunk back to block hashes and card keys. */
export function mapExtractResponse(res: ExtractResponse, p: ExtractChunkPrompt, cardQuestions: ReadonlyMap<string, string>): ChunkMapping {
  const stats = new Map<string, ProposedStat[]>();
  const warnings: string[] = [];
  const byId = new Map<string, ProposedStat[]>();
  for (const rb of res.blocks) {
    const b = p.blocks.get(rb.id.trim());
    if (!b) {
      warnings.push(`unknown block id ${rb.id}`);
      continue;
    }
    const list = stats.get(b.hash) ?? [];
    for (const s of rb.stats) {
      const text = cleanStatText(s.text);
      if (!text) continue;
      if (!STAT_START_RE.test(text)) warnings.push(`not phrased as an ability: "${text}"`);
      if (list.length >= 3) {
        warnings.push(`more than 3 stats for ${rb.id}`);
        break;
      }
      list.push({ text, kind: s.kind, tier: s.tier });
    }
    if (list.length) {
      stats.set(b.hash, list);
      byId.set(rb.id.trim(), list);
    }
  }
  const links: ProposedCardLink[] = [];
  for (const rc of res.cards) {
    const card = p.cards.get(rc.id.trim());
    if (!card) {
      warnings.push(`unknown card id ${rc.id}`);
      continue;
    }
    const link: ProposedCardLink = { card, question: cardQuestions.get(card) ?? "", existing: [], proposed: [] };
    for (const ref of rc.stats) {
      const r = ref.trim();
      const m = /^(b\d+)\.(\d+)$/.exec(r);
      if (m) {
        const b = p.blocks.get(m[1]);
        const idx = Number(m[2]) - 1;
        if (b && byId.get(m[1]) && idx >= 0 && idx < byId.get(m[1])!.length) link.proposed.push({ block: b.hash, index: idx });
        else warnings.push(`card ${rc.id}: unknown stat ${r}`);
        continue;
      }
      const k = p.known.get(r);
      if (!k) warnings.push(`card ${rc.id}: unknown stat ${r}`);
      else if ("stat" in k) link.existing.push(k.stat);
      else link.proposed.push({ block: k.block, index: k.index });
    }
    if (link.existing.length || link.proposed.length) links.push(link);
  }
  return { stats, links, warnings };
}

export interface ExtractionRun {
  sent: Block[];
  stats: Map<string, ProposedStat[]>;
  cardLinks: ProposedCardLink[];
  warnings: string[];
  results: RoutedResult<ExtractResponse>[];
  prompts: string[];
  /** The consolidation request, if there was one. */
  consolidation?: RoutedResult<ConsolidateResponse>;
}

/** Runs the extraction of one note (several requests for long notes, sequential). Throws AiJobError on failure. */
/** DeepSeek leaves "cards" out on notes without flashcards although the strict schema requires it (v3 run, 30.10.). */
function withCardsList(result: unknown): unknown {
  return result && typeof result === "object" && !("cards" in result) ? { ...result, cards: [] } : result;
}

export async function runExtraction(router: Pick<AIRouter, "generateJSON">, note: ExtractNoteInput, opts: ExtractOptions = {}): Promise<ExtractionRun> {
  const maxBlock = opts.maxBlockChars ?? 1500;
  const chunks = chunkBlocks(note.blocks, opts.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS, maxBlock);
  const meta = { ...note, outline: note.outline ?? outlineFromBlocks(note.blocks) };
  const questions = new Map(note.cards.map((c) => [c.key, c.question]));
  const run: ExtractionRun = { sent: [], stats: new Map(), cardLinks: [], warnings: [], results: [], prompts: [] };
  const earlier: EarlierProposal[] = [];
  const links = new Map<string, ProposedCardLink>();
  for (let i = 0; i < chunks.length; i++) {
    const p = buildExtractPrompt(meta, chunks[i], earlier, { index: i, count: chunks.length }, maxBlock);
    run.prompts.push(p.prompt);
    const r = await router.generateJSON<ExtractResponse>(
      "extract_stats",
      { system: systemIn(EXTRACT_SYSTEM, contentLang(note.subject, p.prompt)), prompt: p.prompt, schema: EXTRACT_SCHEMA, repair: withCardsList, ...(opts.thinking ? { thinking: true } : {}) },
      opts.subjectId ? { subject: opts.subjectId } : {},
    );
    run.results.push(r);
    if (!r.ok) throw new AiJobError("extract_stats", r);
    const m = mapExtractResponse(r.value, p, questions);
    run.sent.push(...chunks[i]);
    run.warnings.push(...m.warnings);
    for (const [h, s] of m.stats) {
      run.stats.set(h, s);
      s.forEach((st, index) => earlier.push({ block: h, index, text: st.text }));
    }
    for (const l of m.links) {
      const prev = links.get(l.card);
      if (!prev) links.set(l.card, l);
      else {
        prev.existing = [...new Set([...prev.existing, ...l.existing])];
        for (const x of l.proposed) if (!prev.proposed.some((y) => y.block === x.block && y.index === x.index)) prev.proposed.push(x);
      }
    }
  }
  run.cardLinks = [...links.values()];
  if (opts.consolidate) await consolidateRun(router, note, run, opts);
  return run;
}

// ---------------------------------------------------------------------------------------------------------------
// Consolidation (docs/extraction-eval.md): fewer stats, and few of them core, because the Daily pulls core stats only.

/** Below this many proposals the second request is not worth a call (a small edit of a note); the core limit still applies. */
export const MIN_CONSOLIDATE_STATS = 3;

/** Measured on the eval notes: 0.7 × DeepSeek's count lands near Gemini's (soft target, the model may stay above it). */
export const statTarget = (proposed: number) => Math.max(Math.min(proposed, 3), Math.round(proposed * 0.7));

/** At most a third of a note's stats are core (plan §3.3 expected "about a third"); existing stats count. */
export function coreLimit(stats: number, existing: readonly { tier?: "core" | "detail" }[] = []): number {
  return Math.max(0, Math.ceil((stats + existing.length) / 3) - existing.filter((e) => e.tier === "core").length);
}

interface Proposal {
  id: string;
  block: string;
  index: number;
  stat: ProposedStat;
  cards: string[];
}

function listProposals(note: ExtractNoteInput, run: Pick<ExtractionRun, "stats" | "cardLinks">): Proposal[] {
  const out: Proposal[] = [];
  const order = [...new Set(note.blocks.map((b) => b.hash))].filter((h) => run.stats.has(h));
  for (const block of order)
    run.stats.get(block)!.forEach((stat, index) => {
      const cards = run.cardLinks.filter((l) => l.proposed.some((p) => p.block === block && p.index === index)).map((l) => l.question);
      out.push({ id: `p${out.length + 1}`, block, index, stat, cards });
    });
  return out;
}

/** The user prompt of the consolidation request. */
export function buildConsolidatePrompt(note: ExtractNoteInput, proposals: readonly Proposal[]): string {
  const byHash = new Map(note.blocks.map((b) => [b.hash, b]));
  const L = [`Note: ${note.file}`, `Subject: ${note.subject}`, "", "Existing stats:"];
  L.push(...(note.existing.length ? note.existing.map((s) => `- ${s.text}`) : ["(none)"]));
  const target = statTarget(proposals.length);
  L.push("", `Limits: about ${target} stats in total (${proposals.length} proposed), at most ${coreLimit(target, note.existing)} of them core.`, "", "Proposed stats:");
  for (const p of proposals) {
    const b = byHash.get(p.block);
    L.push(`[${p.id}] (${p.stat.tier}, ${p.stat.kind}) ${p.stat.text}`);
    if (b) L.push(`  block: ${b.headingPath.join(" › ")}: ${clip(b.text.replace(/\s+/g, " "), 160)}`);
    for (const q of p.cards) L.push(`  flashcard: ${clip(q.replace(/\s+/g, " "), 120)}`);
  }
  return L.join("\n");
}

/** Demotes core stats past `limit`, keeping the first ones. */
function limitCore<T extends { stat: ProposedStat }>(ranked: readonly T[], limit: number): void {
  let core = 0;
  for (const r of ranked) if (r.stat.tier === "core" && ++core > limit) r.stat = { ...r.stat, tier: "detail" };
}

/**
 * Puts the entries back into the run: stats per block in note order. A card link to a merged stat goes to the stat that
 * absorbed it (`from` holds the proposal ids).
 */
function rebuildRun(
  note: ExtractNoteInput,
  run: ExtractionRun,
  proposals: readonly Proposal[],
  entries: readonly { block: string; stat: ProposedStat; from: readonly string[] }[],
): void {
  const stats = new Map<string, ProposedStat[]>();
  const place = new Map<(typeof entries)[number], { block: string; index: number }>();
  for (const hash of new Set(note.blocks.map((b) => b.hash)))
    for (const e of entries.filter((x) => x.block === hash)) {
      const list = stats.get(hash) ?? [];
      place.set(e, { block: hash, index: list.length });
      list.push(e.stat);
      stats.set(hash, list);
    }
  const idOf = new Map(proposals.map((p) => [`${p.block}#${p.index}`, p.id]));
  run.cardLinks = run.cardLinks.flatMap((l) => {
    const ids = l.proposed.map((p) => idOf.get(`${p.block}#${p.index}`));
    const proposed: ProposedCardLink["proposed"] = [];
    for (const e of entries) {
      const to = place.get(e)!;
      if (ids.some((id) => id && e.from.includes(id)) && !proposed.some((p) => p.block === to.block && p.index === to.index)) proposed.push(to);
    }
    return proposed.length || l.existing.length ? [{ ...l, proposed }] : [];
  });
  run.stats = stats;
}

/** Maps the consolidation answer. Pure; the caller rebuilds the run from the entries. */
export function mapConsolidateResponse(res: ConsolidateResponse, proposals: readonly Proposal[]): { entries: { block: string; stat: ProposedStat; from: string[] }[]; warnings: string[] } {
  const byId = new Map(proposals.map((p) => [p.id, p]));
  const warnings: string[] = [];
  const used = new Set<string>();
  const entries: { block: string; stat: ProposedStat; from: string[] }[] = [];
  for (const s of res.stats) {
    const from: string[] = [];
    for (const raw of s.from) {
      const id = raw.trim();
      if (!byId.has(id)) warnings.push(`consolidation: unknown stat ${raw}`);
      else if (used.has(id)) warnings.push(`consolidation: ${id} used twice`);
      else from.push(id);
    }
    const text = cleanStatText(s.text);
    // A stat without a source would have no block to anchor to.
    if (!from.length || !text) continue;
    if (!STAT_START_RE.test(text)) warnings.push(`not phrased as an ability: "${text}"`);
    from.forEach((id) => used.add(id));
    // The anchor must be a block the merged stats came from, so it is always a valid block of this note.
    const anchor = from.includes(s.anchor.trim()) ? s.anchor.trim() : from[0];
    entries.push({ block: byId.get(anchor)!.block, stat: { text, kind: s.kind, tier: s.tier }, from });
  }
  // A left-out stat is dropped on purpose, unless a flashcard tests it: a card is the user's own proof that it matters.
  for (const p of proposals)
    if (!used.has(p.id) && p.cards.length) {
      warnings.push(`consolidation: kept ${p.id}, a flashcard tests it`);
      entries.push({ block: p.block, stat: p.stat, from: [p.id] });
    }
  return { entries, warnings };
}

/**
 * Second pass of an extraction, in place. Failure keeps the proposals (they are paid for, and Review catches them). A
 * note Gemini extracted skips the pass: Gemini's counts were fine, and its free tier is the fallback. The core limit
 * applies either way; without the pass, stats with a flashcard come first.
 */
async function consolidateRun(router: Pick<AIRouter, "generateJSON">, note: ExtractNoteInput, run: ExtractionRun, opts: ExtractOptions): Promise<void> {
  const proposals = listProposals(note, run);
  if (!proposals.length) return;
  let entries = proposals.map((p) => ({ block: p.block, stat: p.stat, from: [p.id] }));
  const hasCard = new Set(proposals.filter((p) => p.cards.length).map((p) => p.id));
  let ranked = [...entries].sort((a, b) => Number(hasCard.has(b.from[0])) - Number(hasCard.has(a.from[0])));
  if (proposals.length >= MIN_CONSOLIDATE_STATS && !run.results.some((r) => r.provider === "gemini")) {
    const r = await router.generateJSON<ConsolidateResponse>(
      "consolidate_stats",
      { system: systemIn(CONSOLIDATE_SYSTEM, contentLang(note.subject, buildConsolidatePrompt(note, proposals))), prompt: buildConsolidatePrompt(note, proposals), schema: CONSOLIDATE_SCHEMA },
      opts.subjectId ? { subject: opts.subjectId } : {},
    );
    run.consolidation = r;
    if (r.ok) {
      const m = mapConsolidateResponse(r.value, proposals);
      run.warnings.push(...m.warnings);
      if (m.entries.length) {
        entries = m.entries;
        ranked = m.entries;
      }
    } else run.warnings.push(`consolidation failed: ${r.reason}`);
  }
  limitCore(ranked, coreLimit(entries.length, note.existing));
  rebuildRun(note, run, proposals, entries);
}

// ---------------------------------------------------------------------------------------------------------------
// Verify

export interface VerifyDecision {
  statId: string;
  action: "keep" | "reword" | "orphan";
  text?: string;
}

export function buildVerifyPrompt(block: Pick<Block, "text" | "headingPath" | "file">, stats: readonly Pick<AtomicStat, "id" | "text">[]): { prompt: string; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  const L = [`Note: ${block.file}`, `Heading: ${block.headingPath.join(" › ") || "(none)"}`, "", "Edited block:", clip(block.text, 3000), "", "Stats of this block:"];
  stats.forEach((s, i) => {
    ids.set(`s${i + 1}`, s.id);
    L.push(`[s${i + 1}] ${s.text}`);
  });
  return { prompt: L.join("\n"), ids };
}

export async function runVerify(
  router: Pick<AIRouter, "generateJSON">,
  block: Pick<Block, "text" | "headingPath" | "file">,
  stats: readonly Pick<AtomicStat, "id" | "text">[],
  subjectId?: string,
): Promise<{ decisions: VerifyDecision[]; add: ProposedStat[]; result: RoutedResult<VerifyResponse> }> {
  const { prompt, ids } = buildVerifyPrompt(block, stats);
  const r = await router.generateJSON<VerifyResponse>("verify_stat", { system: systemIn(VERIFY_SYSTEM, contentLang(subjectId, prompt)), prompt, schema: VERIFY_SCHEMA }, subjectId ? { subject: subjectId } : {});
  if (!r.ok) throw new AiJobError("verify_stat", r);
  const decisions: VerifyDecision[] = [];
  for (const d of r.value.stats) {
    const statId = ids.get(d.id.trim());
    if (!statId || decisions.some((x) => x.statId === statId)) continue;
    const text = d.text ? cleanStatText(d.text) : "";
    // A reword without text is a keep.
    decisions.push(d.action === "reword" && text ? { statId, action: "reword", text } : { statId, action: d.action === "reword" ? "keep" : d.action });
  }
  // Stats the model skipped are kept (the safe default: history stays attached, the text is unchanged).
  for (const s of stats) if (!decisions.some((d) => d.statId === s.id)) decisions.push({ statId: s.id, action: "keep" });
  const add = r.value.add.map((a) => ({ text: cleanStatText(a.text), kind: a.kind, tier: a.tier })).filter((a) => a.text);
  return { decisions, add, result: r };
}

// ---------------------------------------------------------------------------------------------------------------
// Topic grouping

export interface GroupInput {
  subject: string;
  area: string | null;
  /** Flashcard deck names and existing topic paths ("Vorgehensmodelle › Spiralmodell"). */
  preferred: readonly string[];
  stats: readonly { id: string; text: string; file: string }[];
}

/**
 * Deck tags → preferred topic names: the last segment below "flashcards/<Subject>/", "-" → " "
 * ("flashcards/Informatik-Systeme-LK/Klasse-11-alt/RAID-und-Backup" → "RAID und Backup").
 */
export function deckTopicNames(decks: readonly (string | null)[]): string[] {
  const out = new Set<string>();
  for (const d of decks) {
    const segs = (d ?? "").split("/").slice(2);
    const last = segs[segs.length - 1];
    if (last) out.add(last.replace(/-/g, " ").trim());
  }
  return [...out].sort((a, b) => a.localeCompare(b, "de"));
}

const fileLabel = (f: string) => (f.split("/").pop() ?? f).replace(/\.md$/, "");

export function buildGroupPrompt(g: GroupInput): { prompt: string; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  const L = [`Subject: ${g.subject}`, `Lernbereich: ${g.area ?? "(none: notes directly in the subject folder)"}`, "", "Preferred names:"];
  L.push(...(g.preferred.length ? g.preferred.map((p) => `- ${p}`) : ["(none)"]));
  L.push("", "Stats:");
  g.stats.forEach((s, i) => {
    ids.set(`s${i + 1}`, s.id);
    L.push(`[s${i + 1}] ${s.text} (note: ${fileLabel(s.file)})`);
  });
  return { prompt: L.join("\n"), ids };
}

/** Max stats per grouping request; bigger Lernbereiche are grouped in parts, later parts see the earlier paths. */
export const GROUP_CHUNK = 200;

export async function runGrouping(router: Pick<AIRouter, "generateJSON">, g: GroupInput, subjectId?: string): Promise<{ paths: Record<string, string[]>; results: RoutedResult<GroupResponse>[] }> {
  const paths: Record<string, string[]> = {};
  const results: RoutedResult<GroupResponse>[] = [];
  const preferred = [...g.preferred];
  for (let i = 0; i < g.stats.length; i += GROUP_CHUNK) {
    const part = { ...g, preferred, stats: g.stats.slice(i, i + GROUP_CHUNK) };
    const { prompt, ids } = buildGroupPrompt(part);
    const r = await router.generateJSON<GroupResponse>("group_topics", { system: systemIn(GROUP_SYSTEM, contentLang(subjectId, prompt)), prompt, schema: GROUP_SCHEMA }, subjectId ? { subject: subjectId } : {});
    results.push(r);
    if (!r.ok) throw new AiJobError("group_topics", r);
    for (const s of r.value.stats) {
      const id = ids.get(s.id.trim());
      const path = cleanTopicPath(s.path);
      if (id && path.length) paths[id] = path;
    }
    for (const p of new Set(Object.values(paths).map((x) => x.join(" › ")))) if (!preferred.includes(p)) preferred.push(p);
  }
  return { paths, results };
}
