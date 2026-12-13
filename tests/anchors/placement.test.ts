import { describe, expect, it } from "vitest";
import { AnchorPlacementError, insertAnchor, kindForSection, placementFor, StaleAnchorTargetError } from "../../src/core/anchors/placement";
import { extractBlocks } from "../../src/core/scan/blocks";
import { approximateSections } from "../../src/core/scan/markdown";

const ID = "su-k3x9qa";

describe("placementFor / kindForSection", () => {
  it("puts paragraphs and list items inline, blocks on their own line", () => {
    expect(placementFor("paragraph")).toBe("inline");
    expect(placementFor("listItem")).toBe("inline");
    expect(placementFor("table")).toBe("ownLine");
    expect(placementFor("callout")).toBe("ownLine");
    expect(placementFor("blockquote")).toBe("ownLine");
  });

  it("maps Obsidian section types", () => {
    expect(kindForSection("callout")).toBe("callout");
    expect(kindForSection("code")).toBeNull();
    expect(kindForSection("list")).toBeNull();
  });
});

describe("insertAnchor inline", () => {
  it("appends to the last line of a paragraph, dropping trailing spaces", () => {
    const text = "Zeile eins\nZeile zwei  \n\nNext\n";
    expect(insertAnchor(text, { kind: "paragraph", startLine: 0, endLine: 1 }, ID)).toBe(
      "Zeile eins\nZeile zwei ^su-k3x9qa\n\nNext\n",
    );
  });

  it("appends to the list item's own line, not its children", () => {
    const text = "- a\n- b\n  - c\n";
    expect(insertAnchor(text, { kind: "listItem", startLine: 1, endLine: 2 }, ID)).toBe("- a\n- b ^su-k3x9qa\n  - c\n");
  });

  it("keeps CRLF line endings", () => {
    expect(insertAnchor("A\r\nB\r\n", { kind: "paragraph", startLine: 0, endLine: 0 }, ID)).toBe("A ^su-k3x9qa\r\nB\r\n");
  });

  it("refuses a line that already has an anchor", () => {
    expect(() => insertAnchor("A ^su-aaaaaa\n", { kind: "paragraph", startLine: 0, endLine: 0 }, ID)).toThrow(
      AnchorPlacementError,
    );
  });
});

describe("insertAnchor on its own line", () => {
  const table = "| a | b |\n|---|---|\n| 1 | 2 |";

  it("adds blank line + marker + blank line before following text", () => {
    expect(insertAnchor(`${table}\nNext`, { kind: "table", startLine: 0, endLine: 2 }, ID)).toBe(
      `${table}\n\n^su-k3x9qa\n\nNext`,
    );
  });

  it("reuses an existing blank line after the block", () => {
    expect(insertAnchor(`${table}\n\nNext\n`, { kind: "table", startLine: 0, endLine: 2 }, ID)).toBe(
      `${table}\n\n^su-k3x9qa\n\nNext\n`,
    );
  });

  it("works at the end of the file with and without a final newline", () => {
    const callout = "> [!note] T\n> body";
    expect(insertAnchor(`${callout}\n`, { kind: "callout", startLine: 0, endLine: 1 }, ID)).toBe(`${callout}\n\n^su-k3x9qa\n`);
    expect(insertAnchor(callout, { kind: "callout", startLine: 0, endLine: 1 }, ID)).toBe(`${callout}\n\n^su-k3x9qa`);
  });

  it("refuses a block that already has an own-line anchor", () => {
    expect(() =>
      insertAnchor(`${table}\n\n^su-aaaaaa\n`, { kind: "table", startLine: 0, endLine: 2 }, ID),
    ).toThrow(AnchorPlacementError);
  });

  it("rejects bad IDs and out-of-range lines", () => {
    expect(() => insertAnchor("A", { kind: "paragraph", startLine: 0, endLine: 0 }, "foo")).toThrow(AnchorPlacementError);
    expect(() => insertAnchor("A", { kind: "paragraph", startLine: 0, endLine: 3 }, ID)).toThrow(AnchorPlacementError);
  });
});

describe("insertAnchor: outdated scans and foreign block IDs", () => {
  const NOTE = ["# H", "Para text here.", "", "| a | b |", "|---|---|", "| 1 | 2 |", "", "Next"].join("\n");
  const scanned = () => {
    // Lines/hash as the scanner saw them before the edit.
    return extractBlocks({ path: "n.md", text: NOTE, ...approximateSections(NOTE) }).blocks;
  };

  it("refuses to write at lines that no longer hold the scanned block", () => {
    const [para, table] = scanned();
    const edited = ["New 1", "New 2", NOTE].join("\n");
    expect(() => insertAnchor(edited, table!, "su-aaaaaa")).toThrow(StaleAnchorTargetError);
    expect(() => insertAnchor(edited, para!, "su-bbbbbb")).toThrow(StaleAnchorTargetError);
    // Unchanged lines: fine.
    expect(insertAnchor(NOTE, table!, "su-aaaaaa")).toContain("| 1 | 2 |\n\n^su-aaaaaa\n\nNext");
    expect(insertAnchor(NOTE, para!, "su-bbbbbb")).toContain("Para text here. ^su-bbbbbb");
  });

  it("never adds a second block ID next to a foreign one", () => {
    expect(() => insertAnchor("Some paragraph text. ^my-id", { kind: "paragraph", startLine: 0, endLine: 0 }, ID)).toThrow(AnchorPlacementError);
    expect(() => insertAnchor("- item ^ref-1", { kind: "listItem", startLine: 0, endLine: 0 }, ID)).toThrow(AnchorPlacementError);
    expect(() => insertAnchor("| a |\n|---|\n\n^tbl\n", { kind: "table", startLine: 0, endLine: 1 }, ID)).toThrow(AnchorPlacementError);
  });
});
