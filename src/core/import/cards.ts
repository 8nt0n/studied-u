// Spaced Repetition cards → Studied.u tasks + approximate FSRS seeds (plan §4.3 point 1, §5.3). Pure.
// A card is identified by file + hash of its question (`cardKey`), so editing the answer keeps its identity.

import { type Card as FsrsCard, State } from "ts-fsrs";
import { addDays, DEFAULT_DAY_START, studyDayStart } from "../clock";
import type { Task } from "../model/task";
import { hashText } from "../scan/hash";
import { parseSrNote, type SrCard, type SrCardKind, type SrParseOptions, type SrSchedule } from "../scan/sr-cards";

export interface ImportedCard {
  /** "<file>#<hash of the question>". */
  key: string;
  file: string;
  kind: SrCardKind;
  deck: string | null;
  question: string;
  answer: string;
  /** One per sibling (reversed cards: front→back, back→front; clozes: one per gap). Empty = new card. */
  schedules: SrSchedule[];
  clozes: SrCard["clozes"];
  clozeText?: string;
  startLine: number;
  endLine: number;
  /** Answer is just an embedded label quiz (`![[…/quizzes/<Name>/index.html]]`): imported by quizzes.ts instead. */
  quizEmbed?: string;
}

const QUIZ_EMBED_RE = /^!\[\[([^\]|#]*\/quizzes\/[^\]|#/]+\/index\.html)(?:[|#][^\]]*)?\]\]$/;

/** Question text as used for the key: no surrounding whitespace, inner whitespace collapsed. */
export function normalizeQuestion(q: string): string {
  return q.normalize("NFC").replace(/\s+/g, " ").trim();
}

export function cardKey(file: string, question: string): string {
  return `${file}#${hashText(normalizeQuestion(question))}`;
}

/** Keys of a note's parsed cards in order. Same question twice: the later ones get "~2", "~3" … so keys stay unique. */
export function cardKeys(file: string, cards: readonly SrCard[]): string[] {
  const seen = new Map<string, number>();
  return cards.map((c) => {
    let key = cardKey(file, c.kind === "cloze" ? (c.clozeText ?? c.question) : c.question);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n > 1) key += `~${n}`;
    return key;
  });
}

export function importCards(file: string, text: string, opts: SrParseOptions = {}): ImportedCard[] {
  return toImportedCards(file, parseSrNote(text, opts).cards);
}

/** Parsed SR cards of one note (e.g. the scanner's `NoteBlocks.cards`) → ImportedCards with their keys. */
export function toImportedCards(file: string, cards: readonly SrCard[]): ImportedCard[] {
  const keys = cardKeys(file, cards);
  return cards.map((c, i) => {
    const key = keys[i]!;
    const out: ImportedCard = {
      key,
      file,
      kind: c.kind,
      deck: c.deck,
      question: c.question,
      answer: c.answer,
      schedules: c.schedules,
      clozes: c.clozes,
      startLine: c.startLine,
      endLine: c.endLine,
    };
    if (c.clozeText !== undefined) out.clozeText = c.clozeText;
    const embed = QUIZ_EMBED_RE.exec(c.answer.trim());
    if (embed?.[1]) out.quizEmbed = embed[1];
    return out;
  });
}

export interface SeedOptions {
  /** Study-day start ("04:00"): an SR due date becomes the start of that study day. */
  dayStart?: string | number;
  /** For `elapsed_days` (deprecated in ts-fsrs, kept for completeness). Default: last review = 0 days. */
  now?: Date;
}

/** SR ease (130 = hardest … 250 default … 350+) → FSRS difficulty 1–10 (linear, 130 → 10, 350 → 1). */
export function easeToDifficulty(ease: number): number {
  const d = 10 - ((ease - 130) * 9) / 220;
  return Math.round(Math.min(10, Math.max(1, d)) * 100) / 100;
}

/**
 * Approximate FSRS state from an SR schedule (plan §5.3): stability ≈ interval (at least 0.5 days),
 * difficulty from ease, last review = due − interval. Not exact, but much better than starting at 0.
 */
export function srToFsrs(s: SrSchedule, opts: SeedOptions = {}): FsrsCard {
  const ds = opts.dayStart ?? DEFAULT_DAY_START;
  const interval = Math.max(0, Math.round(s.interval));
  const due = studyDayStart(s.due, ds);
  const last = studyDayStart(addDays(s.due, -interval), ds);
  const elapsed = opts.now ? Math.max(0, Math.floor((opts.now.getTime() - last.getTime()) / 86_400_000)) : 0;
  return {
    due,
    stability: Math.max(0.5, interval),
    difficulty: easeToDifficulty(s.ease),
    elapsed_days: elapsed,
    scheduled_days: interval,
    learning_steps: 0,
    reps: Math.max(1, Math.round(Math.log2(interval + 1))),
    lapses: 0,
    state: interval >= 1 ? State.Review : State.Learning,
    last_review: last,
  };
}

/** One seed per sibling; null where the card was never reviewed. */
export function cardSeeds(card: ImportedCard, opts: SeedOptions = {}): FsrsCard[] {
  return card.schedules.map((s) => srToFsrs(s, opts));
}

/** Seed for the stat(s) the card is linked to: the weakest sibling (lowest stability), or null for a new card. */
export function cardSeed(card: ImportedCard, opts: SeedOptions = {}): FsrsCard | null {
  const seeds = cardSeeds(card, opts);
  if (seeds.length === 0) return null;
  return seeds.reduce((a, b) => (b.stability < a.stability ? b : a));
}

export const CARD_TASK_SECONDS = 20;

/**
 * Tasks for a card (source "card", not yet linked to stats; the AI links them, §4.3): basic/multi → one flashcard,
 * reversed → two flashcards (front→back, back→front), cloze → one cloze task with all gaps. Quiz embeds → none.
 */
export function cardToTasks(card: ImportedCard, created?: string): Task[] {
  if (card.quizEmbed) return [];
  const id = `card-${hashText(card.key)}`;
  const base = { statIds: [] as string[], level: 1 as const, estSeconds: CARD_TASK_SECONDS, source: "card" as const, origin: { file: card.file, cardKey: card.key } };
  const withCreated = <T extends Task>(t: T): T => (created ? { ...t, created } : t);
  if (card.kind === "cloze") {
    let n = 0;
    const text = (card.clozeText ?? card.answer).replace(/==([^=\n]+?)==/g, () => `{{${n++}}}`);
    return [withCreated({ ...base, id, type: "cloze", payload: { text, gaps: card.clozes.map((g) => ({ answer: g.answer })) } })];
  }
  const tasks: Task[] = [withCreated({ ...base, id, type: "flashcard", payload: { front: card.question, back: card.answer } })];
  if (card.kind === "singleReversed" || card.kind === "multiReversed") {
    tasks.push(withCreated({ ...base, id: `${id}-r`, type: "flashcard", payload: { front: card.answer, back: card.question } }));
  }
  return tasks;
}

export interface CardCounts {
  notes: number;
  cards: number;
  /** Sibling schedules (SR comment entries). */
  schedules: number;
  /** Cards with at least one schedule. */
  scheduledCards: number;
  byKind: Record<SrCardKind, number>;
  quizEmbeds: number;
}

export function countCards(cards: readonly ImportedCard[]): CardCounts {
  const byKind: Record<SrCardKind, number> = { single: 0, singleReversed: 0, multi: 0, multiReversed: 0, cloze: 0 };
  for (const c of cards) byKind[c.kind]++;
  return {
    notes: new Set(cards.map((c) => c.file)).size,
    cards: cards.length,
    schedules: cards.reduce((n, c) => n + c.schedules.length, 0),
    scheduledCards: cards.filter((c) => c.schedules.length > 0).length,
    byKind,
    quizEmbeds: cards.filter((c) => c.quizEmbed).length,
  };
}
