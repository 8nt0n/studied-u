/** Bundled by scripts/extract-eval.mjs: runs the extract_stats job on a few dev-vault notes. Keys are never printed. */
import "./node-window";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createAiLayer } from "../src/ai/create";
import { replayTransport, type ReplayMode } from "../src/ai/replay";
import { fetchTransport } from "./fetch-transport";
import { cardKeys } from "../src/core/import/cards";
import { defaultSharedSettings } from "../src/core/model/settings";
import { extractBlocks } from "../src/core/scan/blocks";
import { approximateSections } from "../src/core/scan/markdown";
import { reconcile } from "../src/core/scan/reconcile";
import { buildExtractPrompt, chunkBlocks, DEFAULT_MAX_CHUNK_CHARS, outlineFromBlocks, runExtraction, type ExtractNoteInput } from "../src/core/stats/jobs";
import { FileReplayStore } from "./lib/replay-files";

export const EVAL_NOTES: { path: string; subject: string; area: string | null; maxChunkChars?: number }[] = [
  { path: "Fächer/👨‍💻 Informatik Systeme LK/Woche 1.md", subject: "Informatik Systeme LK", area: null },
  { path: "Fächer/👨‍💻 Informatik Systeme LK/Klasse 11 - alt/3️⃣ RAID + Backup/3.1 RAID.md", subject: "Informatik Systeme LK", area: "Klasse 11 - alt" },
  { path: "Fächer/👨‍💻 Informatik Systeme LK/1️⃣ Prozessmodellierung/1. 🧱 Grundlagen/🧠 Prozessverständniss.md", subject: "Informatik Systeme LK", area: "Prozessmodellierung" },
  // Second subject for the Phase 1 end-to-end test on the emulator (docs/phase1.md).
  { path: "Fächer/🧬 Biologie/1. Ökologie/1.2 Ökosysteme ganzheitlich betrachten/1.2 Ökosysteme ganzhteilich betrachten.md", subject: "Biologie", area: "1. Ökologie" },
];

/** Same input the pipeline builds for a note without stats (tests/stats/extract-replay.test.ts uses it too). */
export function evalInput(vault: string, n: (typeof EVAL_NOTES)[number]): ExtractNoteInput {
  const text = readFileSync(join(vault, n.path), "utf8");
  const nb = extractBlocks({ path: n.path, text, ...approximateSections(text) });
  const blocks = reconcile([], nb.blocks).candidates;
  const keys = cardKeys(n.path, nb.cards);
  return {
    file: n.path,
    subject: n.subject,
    area: n.area,
    blocks,
    outline: outlineFromBlocks(nb.blocks),
    existing: [],
    cards: nb.cards.map((c, i) => ({ key: keys[i]!, question: c.question, answer: c.answer })),
  };
}

/** Inputs are saved next to the recordings so tests/stats/extract-replay.test.ts replays without the dev vault. */
export const INPUTS_DIR = "extract-inputs";

/** The saved input wins over the dev vault: recordings of both providers stay comparable and replayable. */
function loadInput(fixturesDir: string, i: number, n: (typeof EVAL_NOTES)[number], vault: string): { input: ExtractNoteInput; maxChunkChars: number } {
  const p = join(fixturesDir, INPUTS_DIR, `${i}.json`);
  if (existsSync(p)) return JSON.parse(readFileSync(p, "utf8")) as { input: ExtractNoteInput; maxChunkChars: number };
  return { input: evalInput(vault, n), maxChunkChars: n.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS };
}

export async function run(o: { geminiKey: string; deepseekKey: string; vault: string; fixturesDir: string; mode: ReplayMode | "dry"; only?: number; thinking?: boolean; consolidate?: boolean; maxCalls?: number }) {
  const shared = defaultSharedSettings();
  shared.ai.timeoutMs = 240_000;
  let realCalls = 0;
  const counting = async (req: Parameters<typeof fetchTransport>[0]) => {
    if (o.maxCalls !== undefined && realCalls >= o.maxCalls) throw new Error(`call cap ${o.maxCalls} reached`);
    realCalls++;
    return fetchTransport(req);
  };
  const events: unknown[] = [];
  const ai = createAiLayer({
    transport: replayTransport(new FileReplayStore(o.fixturesDir), { mode: o.mode === "dry" ? "replay" : o.mode, inner: counting }),
    keys: { deepseek: () => o.deepseekKey || null, gemini: () => o.geminiKey || null },
    settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
    log: (e) => void events.push(e),
  });
  const out = [];
  for (const [i, n] of EVAL_NOTES.entries()) {
    if (o.only !== undefined && o.only !== i) continue;
    const { input, maxChunkChars } = loadInput(o.fixturesDir, i, n, o.vault);
    if (o.mode !== "dry") {
      mkdirSync(join(o.fixturesDir, INPUTS_DIR), { recursive: true });
      writeFileSync(join(o.fixturesDir, INPUTS_DIR, `${i}.json`), JSON.stringify({ input, maxChunkChars }, null, 1) + "\n");
    }
    const chunks = chunkBlocks(input.blocks, maxChunkChars);
    if (o.mode === "dry") {
      const p = buildExtractPrompt({ ...input }, chunks[0]!, [], { index: 0, count: chunks.length });
      out.push({ note: n.path, blocks: input.blocks.length, cards: input.cards.length, chunks: chunks.length, chars: input.blocks.reduce((s, b) => s + b.text.length, 0), prompt0: p.prompt });
      continue;
    }
    const t0 = Date.now();
    try {
      const r = await runExtraction(ai.router, input, { maxChunkChars, thinking: o.thinking, consolidate: o.consolidate });
      const byHash = new Map(input.blocks.map((b) => [b.hash, b]));
      out.push({
        note: n.path,
        ms: Date.now() - t0,
        blocks: input.blocks.length,
        chunks: chunks.length,
        usages: r.results.flatMap((x) => x.usages),
        attempts: r.results.map((x) => x.attempts),
        costUsd: [...r.results, ...(r.consolidation ? [r.consolidation] : [])].reduce((s, x) => s + (x.costUsd ?? 0), 0),
        consolidation: r.consolidation?.usages,
        warnings: r.warnings,
        stats: [...r.stats].map(([h, s]) => ({ block: byHash.get(h)?.text.slice(0, 160), heading: byHash.get(h)?.headingPath.join(" › "), stats: s })),
        cardLinks: r.cardLinks.map((l) => ({ q: l.question.slice(0, 80), existing: l.existing, proposed: l.proposed.map((p) => `${byHash.get(p.block)?.text.slice(0, 40)}#${p.index}`) })),
      });
    } catch (e) {
      out.push({ note: n.path, error: String(e), ms: Date.now() - t0 });
    }
  }
  return { out, realCalls, events };
}
