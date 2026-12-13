// Imported tasks (plan §4.3 steps 1–2): flashcards and label quizzes become bank tasks with stable ids
// (card-<hash of card key>, quiz-<hash of index path>), so re-importing updates instead of duplicating.
// Stat ids come from stats.json `cardLinks`; quizzes stay unlinked (statIds []) until a stat claims them.

import { cardToTasks, type ImportedCard } from "../import/cards";
import { quizToLabelTask } from "../import/quizzes";
import type { Task } from "../model/task";
import type { TaskBank, UpsertResult } from "./bank";

export interface ImportSources {
  cards: readonly ImportedCard[];
  /** Label quizzes: vault path of index.html + its content. */
  quizzes?: readonly { path: string; html: string }[];
  /** stats.json cardLinks: card key → stat ids. */
  cardLinks: Readonly<Record<string, readonly string[]>>;
  /** Quiz index path → stat ids (optional, e.g. a stat of the note that embeds the quiz). */
  quizLinks?: Readonly<Record<string, readonly string[]>>;
  /** Vault path → subject id (null = outside every subject: skipped). */
  subjectOf: (path: string) => string | null;
}

/**
 * Quiz → stat ids from the cards whose answer embeds the quiz (`![[…/quizzes/X/index.html]]`): the stats such a card
 * is linked to in stats.json `cardLinks` test the quiz. `resolve` maps the embed link to the quiz's vault path
 * (default: the link as written).
 */
export function quizLinksFromCards(
  cards: readonly Pick<ImportedCard, "key" | "file" | "quizEmbed">[],
  cardLinks: Readonly<Record<string, readonly string[]>>,
  resolve: (link: string, from: string) => string | null = (l) => l,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const c of cards) {
    if (!c.quizEmbed) continue;
    const path = resolve(c.quizEmbed, c.file);
    const ids = cardLinks[c.key] ?? [];
    if (!path || !ids.length) continue;
    out[path] = [...new Set([...(out[path] ?? []), ...ids])].sort();
  }
  return out;
}

/** All imported tasks, grouped by subject. */
export function importedTasks(src: ImportSources): Map<string, Task[]> {
  const out = new Map<string, Task[]>();
  const push = (subject: string | null, t: Task) => {
    if (!subject) return;
    const list = out.get(subject) ?? [];
    list.push(t);
    out.set(subject, list);
  };
  for (const card of src.cards) {
    const statIds = [...new Set(src.cardLinks[card.key] ?? [])];
    for (const t of cardToTasks(card)) push(src.subjectOf(card.file), { ...t, statIds });
  }
  for (const q of src.quizzes ?? []) {
    let t: Task;
    try {
      t = quizToLabelTask(q.path, q.html);
    } catch (e) {
      console.warn(`[studied-u] quiz ${q.path} not imported`, e);
      continue;
    }
    push(src.subjectOf(q.path), { ...t, statIds: [...new Set(src.quizLinks?.[q.path] ?? [])] });
  }
  return out;
}

/** Writes the imported tasks into this device's bank files (only new or changed ones). */
export async function syncImportedTasks(bank: TaskBank, src: ImportSources): Promise<Map<string, UpsertResult>> {
  const res = new Map<string, UpsertResult>();
  for (const [subject, tasks] of importedTasks(src)) res.set(subject, await bank.upsert(subject, tasks));
  return res;
}
