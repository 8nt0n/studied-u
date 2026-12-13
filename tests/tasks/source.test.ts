import { describe, expect, it } from "vitest";
import { extractBlocks } from "../../src/core/scan/blocks";
import { approximateSections } from "../../src/core/scan/markdown";
import { SOURCE_FOLLOW_MAX, statSource } from "../../src/core/tasks/source";

const blocks = (lines: string[]) => {
  const text = lines.join("\n");
  return extractBlocks({ path: "n.md", text, ...approximateSections(text) }).blocks;
};

describe("statSource (beta.7, A4)", () => {
  it("an anchor block that announces a list gets the whole list, and nothing after it", () => {
    const b = blocks(["# Steuern", "", "Der Staat hat diese drei Aufgaben: ^su-imem3c", "", "- Allokation", "- Distribution", "- Stabilisierung", "", "Ein neuer Absatz."]);
    expect(statSource(b, "su-imem3c")).toEqual({ headingPath: ["Steuern"], text: "Der Staat hat diese drei Aufgaben:\n- Allokation\n- Distribution\n- Stabilisierung" });
  });
  it("a paragraph that is announced is added alone; a block without a colon stays as it is", () => {
    const b = blocks(["# A", "", "Es gilt: ^su-aaaaaa", "", "Die Summe der Winkel ist 180°.", "", "Noch ein Absatz.", "", "Ohne Doppelpunkt ^su-bbbbbb", "", "- Liste"]);
    expect(statSource(b, "su-aaaaaa")!.text).toBe("Es gilt:\nDie Summe der Winkel ist 180°.");
    expect(statSource(b, "su-bbbbbb")!.text).toBe("Ohne Doppelpunkt");
  });
  it("stops at a gap of two blank lines, at a new section and at the cap; unknown anchor = null", () => {
    expect(statSource(blocks(["# A", "", "Drei Punkte: ^su-aaaaaa", "", "", "- weit weg"]), "su-aaaaaa")!.text).toBe("Drei Punkte:");
    expect(statSource(blocks(["# A", "", "Drei Punkte: ^su-aaaaaa", "## B", "- anderer Abschnitt"]), "su-aaaaaa")!.text).toBe("Drei Punkte:");
    const long = Array.from({ length: 40 }, (_, i) => `- ${"x".repeat(50)} ${i}`);
    const t = statSource(blocks(["# A", "", "Viele Punkte: ^su-aaaaaa", "", ...long]), "su-aaaaaa")!.text;
    expect(t.length - "Viele Punkte:".length).toBeLessThanOrEqual(SOURCE_FOLLOW_MAX + 40);
    expect(t.split("\n").length).toBeLessThan(41);
    expect(statSource(blocks(["# A", "", "x"]), "su-zzzzzz")).toBeNull();
  });
});
