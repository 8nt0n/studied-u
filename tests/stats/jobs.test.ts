import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXTRACT_SYSTEM } from "../../src/core/prompts/extract-stats";
import { extractBlocks } from "../../src/core/scan/blocks";
import { approximateSections } from "../../src/core/scan/markdown";
import {
  AiJobError,
  buildExtractPrompt,
  chunkBlocks,
  deckTopicNames,
  mapExtractResponse,
  outlineFromBlocks,
  runExtraction,
  runGrouping,
  runVerify,
} from "../../src/core/stats/jobs";
import { fakeRouter } from "./helpers";
import { setLang } from "../../src/core/i18n";

// The recordings were made with the German prompts, which systemIn() leaves unchanged.
beforeAll(() => setLang("de"));
afterAll(() => setLang("en"));

const text = [
  "# Auftrag 1",
  "## Auftrag 1.1 (Pflicht)",
  "> Schau dir das Video an.",
  "",
  "Software ist die Gesamtheit aller Programme und Daten eines Computersystems.",
  "",
  "# Vorgehensmodelle",
  "- Wasserfallmodell: Phasen nacheinander",
  "- Spiralmodell: Zyklen mit Risikoanalyse",
].join("\n");
const nb = extractBlocks({ path: "A.md", text, ...approximateSections(text) });
const blocks = nb.blocks;
const note = { file: "A.md", subject: "Informatik", area: "SE", existing: [{ id: "k3x9qa", text: "Kann Software definieren" }], cards: [{ key: "A.md#c1", question: "Was ist Software?", answer: "Programme + Daten" }] };

describe("extraction prompt", () => {
  it("lists blocks under headings with temporary ids, existing stats and cards; the system text is fixed", () => {
    const p = buildExtractPrompt({ ...note, outline: outlineFromBlocks(blocks) }, blocks);
    expect(p.prompt).toContain("Lernbereich: SE");
    expect(p.prompt).toContain("Heading outline:\nAuftrag 1\n  Auftrag 1.1 (Pflicht)\nVorgehensmodelle");
    expect(p.prompt).toContain("## Auftrag 1 › Auftrag 1.1 (Pflicht)\n[b1] Schau dir das Video an.\n[b2] Software ist");
    expect(p.prompt).toContain("[s1] Kann Software definieren");
    expect(p.prompt).toContain("[c1] Q: Was ist Software? | A: Programme + Daten");
    expect(p.blocks.get("b3")!.text).toBe("Wasserfallmodell: Phasen nacheinander");
    // Fixed prefix: nothing note-specific in the system text.
    expect(EXTRACT_SYSTEM).not.toContain("A.md");
  });
  it("chunks long notes; a single huge block gets its own chunk", () => {
    const items = [{ text: "a".repeat(50) }, { text: "b".repeat(50) }, { text: "c".repeat(5000) }, { text: "d" }];
    expect(chunkBlocks(items, 130).map((c) => c.length)).toEqual([2, 1, 1]);
    expect(chunkBlocks(items, 10_000).length).toBe(1);
  });
  it("maps answers back to block hashes, existing stats and card keys; flags bad output", () => {
    const p = buildExtractPrompt(note, blocks);
    const m = mapExtractResponse(
      {
        blocks: [
          { id: "b2", stats: [{ text: "Kann den Begriff Software definieren.", kind: "begriff", tier: "core" }] },
          { id: "b9", stats: [{ text: "Kann x", kind: "fakt", tier: "detail" }] },
          { id: "b3", stats: [{ text: "Das Wasserfallmodell", kind: "ablauf", tier: "core" }] },
        ],
        cards: [{ id: "c1", stats: ["b2.1", "s1", "b2.7", "zz"] }],
      },
      p,
      new Map([["A.md#c1", "Was ist Software?"]]),
    );
    expect(m.stats.get(blocks[1]!.hash)).toEqual([{ text: "Kann den Begriff Software definieren", kind: "begriff", tier: "core" }]);
    expect(m.links).toEqual([{ card: "A.md#c1", question: "Was ist Software?", existing: ["k3x9qa"], proposed: [{ block: blocks[1]!.hash, index: 0 }] }]);
    expect(m.warnings).toEqual(expect.arrayContaining(["unknown block id b9", 'not phrased as an ability: "Das Wasserfallmodell"', "card c1: unknown stat b2.7", "card c1: unknown stat zz"]));
  });
  it("runs chunk after chunk; later chunks see earlier proposals as p-ids and cards may link to them", async () => {
    const { router, calls } = fakeRouter({
      extract_stats: [
        { blocks: [{ id: "b2", stats: [{ text: "Kann Software definieren und abgrenzen", kind: "begriff", tier: "core" }] }], cards: [] },
        (req: { prompt: string }) => {
          expect(req.prompt).toContain("Part 2 of 2");
          expect(req.prompt).toMatch(/\[p2\] Kann Software definieren und abgrenzen/);
          return { blocks: [{ id: "b1", stats: [{ text: "Kann das Wasserfallmodell beschreiben", kind: "ablauf", tier: "core" }] }], cards: [{ id: "c1", stats: ["p2"] }] };
        },
      ],
    });
    const r = await runExtraction(router, { ...note, blocks }, { maxChunkChars: 140 });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.system).toBe(EXTRACT_SYSTEM);
    expect(r.sent).toHaveLength(blocks.length);
    expect([...r.stats.values()].flat().map((s) => s.text)).toEqual(["Kann Software definieren und abgrenzen", "Kann das Wasserfallmodell beschreiben"]);
    expect(r.cardLinks[0]!.proposed).toEqual([{ block: blocks[1]!.hash, index: 0 }]);
  });
  it("a failed request throws AiJobError; only real HTTP trouble is retryable", async () => {
    const { router } = fakeRouter({ extract_stats: [{ fail: "http" }, { fail: "http", skipped: true }, { fail: "declined" }] });
    const e1 = await runExtraction(router, { ...note, blocks }).catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(AiJobError);
    expect((e1 as AiJobError).retryable).toBe(true);
    expect(((await runExtraction(router, { ...note, blocks }).catch((e: unknown) => e)) as AiJobError).retryable).toBe(false);
    expect(((await runExtraction(router, { ...note, blocks }).catch((e: unknown) => e)) as AiJobError).retryable).toBe(false);
  });
});

describe("verify and grouping jobs", () => {
  it("verify maps decisions; a reword without text and skipped stats are kept", async () => {
    const { router, calls } = fakeRouter({
      verify_stat: [{ stats: [{ id: "s1", action: "reword", text: "Kann neu." }, { id: "s2", action: "reword" }, { id: "s3", action: "orphan" }], add: [{ text: "Kann etwas Neues", kind: "fakt", tier: "detail" }] }],
    });
    const stats = ["a", "b", "c", "d"].map((id) => ({ id, text: `Kann ${id}` }));
    const r = await runVerify(router, { file: "A.md", text: "Block", headingPath: ["H"] }, stats);
    expect(calls[0]!.prompt).toContain("[s4] Kann d");
    expect(r.decisions).toEqual([
      { statId: "a", action: "reword", text: "Kann neu" },
      { statId: "b", action: "keep" },
      { statId: "c", action: "orphan" },
      { statId: "d", action: "keep" },
    ]);
    expect(r.add).toEqual([{ text: "Kann etwas Neues", kind: "fakt", tier: "detail" }]);
  });
  it("grouping passes deck names as preferred names and maps ids back", async () => {
    expect(deckTopicNames(["flashcards/Informatik-Systeme-LK/Klasse-11-alt/RAID-und-Backup", null, "flashcards/Informatik-Systeme-LK"])).toEqual(["RAID und Backup"]);
    const { router, calls } = fakeRouter({ group_topics: [{ stats: [{ id: "s1", path: ["RAID", "RAID 5"] }, { id: "s2", path: [" Backup ", ""] }, { id: "s7", path: ["X"] }] }] });
    const r = await runGrouping(router, { subject: "Info", area: "Klasse 11 - alt", preferred: ["RAID und Backup"], stats: [{ id: "aaa", text: "Kann RAID 5", file: "F/3.1 RAID.md" }, { id: "bbb", text: "Kann Backup", file: "F/3.2 Backup.md" }] });
    expect(calls[0]!.prompt).toContain("- RAID und Backup");
    expect(calls[0]!.prompt).toContain("[s1] Kann RAID 5 (note: 3.1 RAID)");
    expect(r.paths).toEqual({ aaa: ["RAID", "RAID 5"], bbb: ["Backup"] });
  });
});
