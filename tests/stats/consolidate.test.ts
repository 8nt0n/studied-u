import { describe, expect, it } from "vitest";
import { CONSOLIDATE_SYSTEM } from "../../src/core/prompts/consolidate-stats";
import { extractBlocks } from "../../src/core/scan/blocks";
import { approximateSections } from "../../src/core/scan/markdown";
import { coreLimit, runExtraction, statTarget, type ExtractNoteInput } from "../../src/core/stats/jobs";
import { fakeRouter, type FakeAnswer } from "./helpers";

const text = ["RAID 1 spiegelt alle Daten.", "", "Viren werden mitgespiegelt.", "", "RAID 0 verteilt Daten auf Platten.", "", "Ohne Redundanz ist alles weg."].join("\n");
const blocks = extractBlocks({ path: "R.md", text, ...approximateSections(text) }).blocks;
const stat = (t: string, tier = "core") => ({ text: t, kind: "fakt", tier });
const extracted = {
  blocks: [
    { id: "b1", stats: [stat("Kann RAID 1 erklären")] },
    { id: "b2", stats: [stat("Weiß, dass Viren mitgespiegelt werden")] },
    { id: "b3", stats: [stat("Kann RAID 0 erklären")] },
    { id: "b4", stats: [stat("Weiß, dass RAID 0 keine Redundanz bietet")] },
  ],
  cards: [{ id: "c1", stats: ["b2.1"] }],
};
const note: ExtractNoteInput = { file: "R.md", subject: "Informatik", area: null, blocks, existing: [], cards: [{ key: "k1", question: "Welche Falle hat RAID 1?", answer: "Viren" }] };
const run = (answer: FakeAnswer, n: ExtractNoteInput = note, provider: "deepseek" | "gemini" = "deepseek", ext: unknown = extracted) => {
  const f = fakeRouter({ extract_stats: [ext], consolidate_stats: [answer] }, provider);
  return runExtraction(f.router, n, { consolidate: true }).then((r) => ({ ...r, calls: f.calls }));
};

describe("consolidation", () => {
  it("merges an idea with its pitfall; the card link follows, the anchor is the chosen source block", async () => {
    const r = await run({
      stats: [
        { text: "Kann RAID 1 erklären und nennen, warum es nicht vor Viren schützt.", kind: "zusammenhang", tier: "core", from: ["p1", "p2"], anchor: "p2" },
        { text: "Kann RAID 0 und seine fehlende Redundanz erklären", kind: "zusammenhang", tier: "detail", from: ["p3", "p4"], anchor: "p3" },
      ],
    });
    expect(r.calls[1]!.prompt).toContain("[p2] (core, fakt) Weiß, dass Viren mitgespiegelt werden");
    expect(r.calls[1]!.prompt).toContain("flashcard: Welche Falle hat RAID 1?");
    expect(r.calls[1]!.prompt).toContain("about 3 stats in total (4 proposed), at most 1 of them core");
    expect([...r.stats.keys()]).toEqual([blocks[1]!.hash, blocks[2]!.hash]);
    expect(r.stats.get(blocks[1]!.hash)![0]!.text).toBe("Kann RAID 1 erklären und nennen, warum es nicht vor Viren schützt");
    expect(r.cardLinks[0]!.proposed).toEqual([{ block: blocks[1]!.hash, index: 0 }]);
    expect(r.warnings).toEqual([]);
    expect(CONSOLIDATE_SYSTEM).not.toContain("R.md");
  });

  it("a wrong anchor falls back to a source block; unknown ids and repeats are ignored; a stat with no source is dropped", async () => {
    const r = await run({
      stats: [
        { text: "Kann RAID 1 erklären", kind: "fakt", tier: "detail", from: ["p1", "p99"], anchor: "p4" },
        { text: "Kann etwas Erfundenes erklären", kind: "fakt", tier: "detail", from: ["p77"], anchor: "p77" },
        { text: "Kann RAID 1 nochmal erklären", kind: "fakt", tier: "detail", from: ["p1"], anchor: "p1" },
        { text: "Weiß, dass Viren mitgespiegelt werden", kind: "fakt", tier: "detail", from: ["p2"], anchor: "p2" },
      ],
    });
    expect(r.stats.get(blocks[0]!.hash)!.map((s) => s.text)).toEqual(["Kann RAID 1 erklären"]);
    expect([...r.stats.values()].flat()).toHaveLength(2);
    expect(r.warnings).toEqual(expect.arrayContaining(["consolidation: unknown stat p99", "consolidation: unknown stat p77", "consolidation: p1 used twice"]));
  });

  it("a left-out stat is gone unless a flashcard tests it", async () => {
    const r = await run({ stats: [{ text: "Kann RAID 1 erklären", kind: "fakt", tier: "core", from: ["p1"], anchor: "p1" }] });
    expect([...r.stats.values()].flat().map((s) => s.text)).toEqual(["Kann RAID 1 erklären", "Weiß, dass Viren mitgespiegelt werden"]);
    expect(r.cardLinks[0]!.proposed).toEqual([{ block: blocks[1]!.hash, index: 0 }]);
  });

  it("the core limit demotes in the model's order, existing stats count", async () => {
    const all = (tier: string) => ({ stats: ["p1", "p2", "p3", "p4"].map((id, i) => ({ text: `Kann Punkt ${i + 1} erklären`, kind: "fakt", tier, from: [id], anchor: id })) });
    const a = await run(all("core"));
    expect([...a.stats.values()].flat().map((s) => s.tier)).toEqual(["core", "core", "detail", "detail"]);
    const b = await run(all("core"), { ...note, existing: [{ id: "a", text: "x", tier: "core" }, { id: "b", text: "y", tier: "core" }] });
    expect([...b.stats.values()].flat().map((s) => s.tier)).toEqual(["detail", "detail", "detail", "detail"]);
    expect(coreLimit(34)).toBe(12);
    expect(statTarget(22)).toBe(15);
    expect(statTarget(2)).toBe(2);
  });

  it("a failed pass keeps the proposals, limited; stats with a card stay core first", async () => {
    const r = await run({ fail: "http" }, note, "deepseek", { ...extracted, cards: [{ id: "c1", stats: ["b4.1"] }] });
    expect([...r.stats.values()].flat().map((s) => s.tier)).toEqual(["core", "detail", "detail", "core"]);
    expect(r.warnings).toEqual(["consolidation failed: http"]);
    expect(r.cardLinks[0]!.proposed).toEqual([{ block: blocks[3]!.hash, index: 0 }]);
  });

  it("no second request for a Gemini extraction or for fewer than 3 stats", async () => {
    const g = await run({ fail: "http" }, note, "gemini");
    expect(g.calls.map((c) => c.job)).toEqual(["extract_stats"]);
    expect([...g.stats.values()].flat()).toHaveLength(4);
    const small = await run({ fail: "http" }, { ...note, cards: [] }, "deepseek", { blocks: extracted.blocks.slice(0, 2), cards: [] });
    expect(small.calls.map((c) => c.job)).toEqual(["extract_stats"]);
    expect([...small.stats.values()].flat().map((s) => s.tier)).toEqual(["core", "detail"]);
  });
});
