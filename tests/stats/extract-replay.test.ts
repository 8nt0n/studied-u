// Replays the recorded extract_stats answers (DeepSeek, prompt v3, 30.10.2026, scripts/extract-eval.mjs) through the real router
// and the real job code. Inputs are snapshots of the dev-vault notes, so the dev vault is not needed.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAiLayer } from "../../src/ai/create";
import { replayTransport } from "../../src/ai/replay";
import { defaultSharedSettings } from "../../src/core/model/settings";
import { type ExtractNoteInput, runExtraction } from "../../src/core/stats/jobs";
import { FileReplayStore } from "../../scripts/lib/replay-files";

const FIXTURES = join(__dirname, "../fixtures/ai");
const inputs = readdirSync(join(FIXTURES, "extract-inputs"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(FIXTURES, "extract-inputs", f), "utf8")) as { input: ExtractNoteInput; maxChunkChars: number });

describe("recorded extraction (scripts/extract-eval.mjs)", () => {
  it("has recordings", () => expect(inputs.length).toBeGreaterThanOrEqual(2));
  for (const { input, maxChunkChars } of inputs)
    it(`replays ${input.file.split("/").pop()}`, async () => {
      const shared = defaultSharedSettings();
      const ai = createAiLayer({
        transport: replayTransport(new FileReplayStore(FIXTURES), { mode: "replay" }),
        keys: { deepseek: () => "replay", gemini: () => null },
        settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
      });
      const r = await runExtraction(ai.router, input, { maxChunkChars });
      const stats = [...r.stats.values()].flat();
      expect(stats.length).toBeGreaterThan(0);
      // Rule checks: at most 3 per block, phrased as abilities, no worksheet instructions as stats.
      for (const list of r.stats.values()) expect(list.length).toBeLessThanOrEqual(3);
      for (const s of stats) {
        expect(s.text).toMatch(/^(Kann|Weiß)[\s,]/);
        expect(s.text).not.toMatch(/Auftrag|Video|Seite \d/);
      }
      expect(r.warnings).toEqual([]);
      // Every card of the note was linked to at least one stat.
      expect(r.cardLinks.length).toBe(input.cards.length);
    });

  it("consolidated: 34 stats, 13 core, RAID 1 pitfall named, anchors valid, all cards still linked (prompt v2, 30.10.2026)", async () => {
    const shared = defaultSharedSettings();
    const counts: [number, number][] = [];
    for (const { input, maxChunkChars } of inputs) {
      const ai = createAiLayer({
        transport: replayTransport(new FileReplayStore(FIXTURES), { mode: "replay" }),
        keys: { deepseek: () => "replay", gemini: () => null },
        settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
      });
      const r = await runExtraction(ai.router, input, { maxChunkChars, consolidate: true });
      expect(r.consolidation?.ok).toBe(true);
      expect(r.warnings).toEqual([]);
      const hashes = new Set(input.blocks.map((b) => b.hash));
      for (const [h, list] of r.stats) {
        expect(hashes.has(h)).toBe(true);
        expect(list.length).toBeLessThanOrEqual(3);
      }
      expect(r.cardLinks.length).toBe(input.cards.length);
      for (const l of r.cardLinks) for (const p of l.proposed) expect(r.stats.get(p.block)?.[p.index]).toBeDefined();
      const stats = [...r.stats.values()].flat();
      counts.push([stats.length, stats.filter((s) => s.tier === "core").length]);
      if (input.file.includes("RAID")) expect(stats.some((s) => /RAID 1\b.*(Viren|Virus)/.test(s.text))).toBe(true);
    }
    expect(counts).toEqual([[15, 5], [11, 4], [4, 2], [4, 2]]);
  });
});
