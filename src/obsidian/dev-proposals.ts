// devMode only: "Studied.u dev: load recorded proposals". Replays the extract_stats recordings of
// scripts/extract-eval.mjs (tests/fixtures/ai, pushed with `npm run deploy -- --replay` to
// Studied.u-Spike/replay/ in the vault) through the real router + job code, and puts the result into the Review
// inbox of the matching notes. Never calls out: the transport is replay-only and the Gemini "key" is a placeholder
// that is only needed so the router does not skip the provider (replay never reads headers).
// Result in window.__suDevProposals (per note: matched/missing blocks, stats, or the error).

import type { App } from "obsidian";
import { createAiLayer } from "../ai/create";
import { type Recording, replayTransport, type ReplayStore } from "../ai/replay";
import { defaultSharedSettings } from "../core/model/settings";
import { type ExtractNoteInput, runExtraction } from "../core/stats/jobs";
import type { StatsPipeline } from "../core/stats/pipeline";

export const REPLAY_DIR = "Studied.u-Spike/replay";

export interface DevProposalResult {
  file: string;
  matched?: number;
  missing?: number;
  stats?: number;
  error?: string;
}

class VaultReplayStore implements ReplayStore {
  constructor(private readonly app: App) {}
  async get(hash: string): Promise<Recording | null> {
    const p = `${REPLAY_DIR}/${hash}.json`;
    if (!(await this.app.vault.adapter.exists(p))) return null;
    return JSON.parse(await this.app.vault.adapter.read(p)) as Recording;
  }
  put(): void {
    // replay only
  }
}

export async function loadRecordedProposals(app: App, stats: StatsPipeline): Promise<DevProposalResult[]> {
  const dir = `${REPLAY_DIR}/extract-inputs`;
  if (!(await app.vault.adapter.exists(dir))) throw new Error(`[studied-u] ${dir} missing (npm run deploy -- --replay)`);
  const shared = defaultSharedSettings();
  const ai = createAiLayer({
    transport: replayTransport(new VaultReplayStore(app), { mode: "replay" }),
    keys: { deepseek: () => "replay-placeholder", gemini: () => null },
    settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
  });
  const files = (await app.vault.adapter.list(dir)).files.filter((f) => f.endsWith(".json")).sort();
  const out: DevProposalResult[] = [];
  for (const f of files) {
    const { input, maxChunkChars } = JSON.parse(await app.vault.adapter.read(f)) as { input: ExtractNoteInput; maxChunkChars: number };
    try {
      const run = await runExtraction(ai.router, input, { maxChunkChars, consolidate: true });
      out.push({ file: input.file, ...(await stats.importProposals(input.file, run)) });
    } catch (e) {
      out.push({ file: input.file, error: String(e instanceof Error ? e.message : e).slice(0, 200) });
    }
  }
  return out;
}
