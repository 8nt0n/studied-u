import { describe, expect, it } from "vitest";
import { insertAnchor } from "../../src/core/anchors/placement";
import { stripAnchors } from "../../src/core/anchors/strip";

describe("stripAnchors", () => {
  it("removes inline and own-line markers, round-tripping insertAnchor", () => {
    const original = "# T\nEin Absatz.\n- Punkt eins\n- Punkt zwei\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n> [!note] X\n> Inhalt\n\nEnde.\n";
    let t = insertAnchor(original, { kind: "paragraph", startLine: 1, endLine: 1 }, "su-aaaaaa");
    t = insertAnchor(t, { kind: "listItem", startLine: 3, endLine: 3 }, "su-bbbbbb");
    t = insertAnchor(t, { kind: "table", startLine: 5, endLine: 7 }, "su-cccccc");
    t = insertAnchor(t, { kind: "callout", startLine: 11, endLine: 12 }, "su-dddddd");
    expect(t).toContain("\n^su-cccccc\n");
    const r = stripAnchors(t);
    expect(r.count).toBe(4);
    expect(r.ids).toEqual(["su-aaaaaa", "su-bbbbbb", "su-cccccc", "su-dddddd"]);
    expect(r.text).toBe(original);
  });
  it("keeps other block IDs, code blocks and CRLF", () => {
    const t = "Mein Absatz ^eigene-id\r\n```\ncode ^su-aaaaaa\n```\r\nText ^su-bbbbbb\r\n";
    const r = stripAnchors(t);
    expect(r.count).toBe(1);
    expect(r.text).toBe("Mein Absatz ^eigene-id\r\n```\r\ncode ^su-aaaaaa\r\n```\r\nText\r\n");
  });
  it("an own-line marker at the end of the file", () => {
    const original = "| a |\n|---|\n| 1 |";
    const t = insertAnchor(original, { kind: "table", startLine: 0, endLine: 2 }, "su-aaaaaa");
    expect(stripAnchors(t).text).toBe(original);
  });
});
