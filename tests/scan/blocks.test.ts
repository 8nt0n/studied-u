import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanHeading, extractBlocks, isDrawingNote, normalizeBlockText } from "../../src/core/scan/blocks";
import { reconcile } from "../../src/core/scan/reconcile";
import { hashText } from "../../src/core/scan/hash";
import { approximateSections } from "../../src/core/scan/markdown";

const scan = (path: string, text: string) => extractBlocks({ path, text, ...approximateSections(text) });

const text = [
  "---",
  "tags: [x]",
  "---",
  "# Software-Engineering",
  "## Spiralmodell",
  "Das Spiralmodell durchläuft vier Quadranten: Ziele festlegen, Risiken analysieren,",
  "entwickeln und testen, nächsten Zyklus planen. ^su-k3x9qa",
  "",
  "- Punkt eins ^su-aaaaaa",
  "  - Unterpunkt",
  "- Punkt zwei",
  "",
  "| a | b |",
  "|---|---|",
  "| 1 | 2 |",
  "",
  "^su-tttttt",
  "",
  "> [!note] Merke",
  "> Callout ohne Anker",
  "",
  "### Tiefer",
  "Absatz ohne Anker.",
  "",
  "![[bild.png]]",
].join("\n");

describe("extractBlocks", () => {
  const { blocks } = scan("Note.md", text);

  it("finds anchorable blocks with kinds and lines", () => {
    expect(blocks.map((b) => [b.kind, b.startLine, b.endLine, b.anchor ?? null])).toEqual([
      ["paragraph", 5, 6, "su-k3x9qa"],
      ["listItem", 8, 8, "su-aaaaaa"],
      ["listItem", 9, 9, null],
      ["listItem", 10, 10, null],
      ["table", 12, 14, "su-tttttt"],
      ["callout", 18, 19, null],
      ["paragraph", 22, 22, null],
    ]);
  });

  it("normalizes text without the marker and hashes it", () => {
    const p = blocks[0]!;
    expect(p.text).toBe(
      "Das Spiralmodell durchläuft vier Quadranten: Ziele festlegen, Risiken analysieren,\nentwickeln und testen, nächsten Zyklus planen.",
    );
    expect(p.hash).toBe(hashText(p.text));
    expect(p.markerLine).toBe(6);
    expect(blocks[1]!.text).toBe("Punkt eins");
    expect(blocks[4]!.markerLine).toBe(16);
    expect(blocks[5]!.text).toBe("[!note] Merke\nCallout ohne Anker");
  });

  it("the hash does not change when an anchor is added", () => {
    const without = scan("Note.md", text.replace(" ^su-k3x9qa", "")).blocks[0]!;
    expect(without.anchor).toBeUndefined();
    expect(without.hash).toBe(blocks[0]!.hash);
  });

  it("builds heading paths", () => {
    expect(blocks[0]!.headingPath).toEqual(["Software-Engineering", "Spiralmodell"]);
    expect(blocks[6]!.headingPath).toEqual(["Software-Engineering", "Spiralmodell", "Tiefer"]);
  });

  it("uses section ids from the cache", () => {
    const t = "Absatz\n\n| a |\n|---|\n| 1 |";
    const s = approximateSections(t);
    s.sections[1]!.id = "su-cccccc";
    const b = extractBlocks({ path: "x.md", text: t, ...s }).blocks;
    expect(b[1]!.anchor).toBe("su-cccccc");
  });

  it("marks flashcard blocks", () => {
    const fx = readFileSync(new URL("../fixtures/cards/preis-vs-wert.md", import.meta.url), "utf8");
    const r = scan("Preis vs Wert.md", fx);
    expect(r.isFlashcardNote).toBe(true);
    expect(r.cards).toHaveLength(3);
    const card = r.blocks.filter((b) => b.flashcard);
    expect(card.length).toBeGreaterThanOrEqual(3);
    expect(card.some((b) => b.text.startsWith("Warum ist jeder Handel"))).toBe(true);
    // The list items of the multi-line answer are part of the card too.
    expect(card.some((b) => b.kind === "listItem" && b.text.startsWith("**Wert:**"))).toBe(true);
    expect(r.blocks.some((b) => !b.flashcard)).toBe(true);
    // The tag line itself is no block.
    expect(r.blocks.some((b) => b.text.startsWith("#flashcards"))).toBe(false);
  });

  it("normalizeBlockText strips list/quote markers and SR comments", () => {
    expect(normalizeBlockText(["- [ ] Aufgabe   mit  Leerzeichen ^su-abcdef"], "listItem")).toBe("Aufgabe mit Leerzeichen");
    expect(normalizeBlockText(["> Zitat", "> zweite <!--SR:!2026-01-01,1,250-->"], "blockquote")).toBe("Zitat\nzweite");
  });
});

describe("cleanHeading", () => {
  it("drops inline HTML from headings", () => {
    expect(cleanHeading('<mark style="background: #fce7e7;">🌱 Nahrungsbeziehungen</mark>')).toBe("🌱 Nahrungsbeziehungen");
    expect(cleanHeading("a < b and c > d")).toBe("a < b and c > d");
    expect(cleanHeading("<br>")).toBe("<br>");
  });
});

describe("foreign block IDs and drawings", () => {
  it("marks blocks that carry a non-Studied.u block ID and keeps the ID out of the text", () => {
    const t = ["Some paragraph text. ^my-id", "", "- Listenpunkt mit Link-Ziel ^ref-1", "", "| a | b |", "|---|---|", "", "^tbl-1", "", "Eigener Absatz ^my-id ^su-abc123"].join("\n");
    const b = scan("n.md", t).blocks;
    expect(b.map((x) => [x.kind, x.text, x.foreignId, x.anchor])).toEqual([
      ["paragraph", "Some paragraph text.", "my-id", undefined],
      ["listItem", "Listenpunkt mit Link-Ziel", "ref-1", undefined],
      ["table", "| a | b |\n|---|---|", "tbl-1", undefined],
      ["paragraph", "Eigener Absatz", "my-id", "su-abc123"],
    ]);
    expect(b[0]!.hash).toBe(hashText("Some paragraph text."));
    const rec = reconcile([], b);
    expect(rec.candidates).toEqual([]);
  });

  it("recognizes Excalidraw drawings", () => {
    expect(isDrawingNote("Deutsch/LB 1/Woche 1/Drawing 2026-09-17 12.12.24.excalidraw.md")).toBe(true);
    expect(isDrawingNote("x.md", { "excalidraw-plugin": "parsed" })).toBe(true);
    expect(isDrawingNote("x.md", { tags: ["a"] })).toBe(false);
  });
});
