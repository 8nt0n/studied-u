// devMode only: "Studied.u dev: create stats for the label quizzes and link them". The emulator vault has no stats
// for the Software-Engineering notes that embed the Spiralmodell / V-Modell / Wasserfallmodell quizzes, so the quiz
// tasks would never reach a Daily. For each such note this links the quiz card (`X beschriften::![[…/index.html]]`)
// to a stat of the note: an existing one, or a new "Kann die Elemente des X im Diagramm benennen" stat proposed
// through the normal Review inbox path (importProposals + accept, so the anchor is written like any other).
// Never calls the AI. Main device only (accept writes anchors). Result in window.__suDevQuizzes.

import { toImportedCards } from "../core/import/cards";
import type { StatsPipeline } from "../core/stats/pipeline";
import type { VaultScanner } from "./scanner";

export const DEV_QUIZZES = ["Spiralmodell", "V-Modell", "Wasserfallmodell"];

export interface DevQuizResult {
  quiz: string;
  file?: string;
  /** Stat the quiz card is linked to now. */
  stat?: string;
  how?: "already" | "existing" | "created";
  error?: string;
}

export async function linkQuizStats(scanner: VaultScanner, stats: StatsPipeline, quizzes = DEV_QUIZZES): Promise<DevQuizResult[]> {
  await stats.refresh();
  const out: DevQuizResult[] = [];
  for (const quiz of quizzes) {
    const hit = [...scanner.notes].flatMap(([file, note]) => toImportedCards(file, note.cards).filter((c) => c.quizEmbed?.endsWith(`/quizzes/${quiz}/index.html`)).map((c) => ({ file, note, card: c })))[0];
    if (!hit) {
      out.push({ quiz, error: "no card embeds this quiz" });
      continue;
    }
    const { file, note, card } = hit;
    const linked = stats.stats.cardLinks[card.key];
    if (linked?.length) {
      out.push({ quiz, file, stat: linked[0]!, how: "already" });
      continue;
    }
    const existing = stats.stats.byFile(file).filter((s) => s.status === "active");
    if (existing.length) {
      await stats.stats.linkCard(card.key, [existing[0]!.id]);
      await stats.stats.save();
      out.push({ quiz, file, stat: existing[0]!.id, how: "existing" });
      continue;
    }
    const blocks = note.blocks.filter((b) => !b.flashcard && !b.anchor && !b.foreignId);
    const block = blocks.find((b) => b.kind === "paragraph" && b.text.includes(quiz)) ?? blocks.find((b) => b.text.includes(quiz)) ?? blocks[0];
    if (!block) {
      out.push({ quiz, file, error: "no free block in the note" });
      continue;
    }
    try {
      await stats.importProposals(file, {
        sent: [block],
        stats: new Map([[block.hash, [{ text: `Kann die Elemente des ${quiz}s im Diagramm benennen und zuordnen`, kind: "ablauf", tier: "core" }]]]),
        cardLinks: [{ card: card.key, question: card.question, existing: [], proposed: [{ block: block.hash, index: 0 }] }],
      });
      const r = await stats.accept(file, [block.hash]);
      out.push({ quiz, file, stat: r.created[0]?.id, how: "created", ...(r.created.length ? {} : { error: `not accepted (stale ${r.stale.length}, retry ${r.retry.length})` }) });
    } catch (e) {
      out.push({ quiz, file, error: String(e instanceof Error ? e.message : e).slice(0, 200) });
    }
  }
  return out;
}
