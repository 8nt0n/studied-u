import { describe, expect, it } from "vitest";
import { ANCHOR_ID_RE, findAnchorInLine, generateAnchorId, isAnchorId } from "../../src/core/anchors/anchor-id";

describe("generateAnchorId", () => {
  it("makes su- + 6 chars from [a-z0-9]", () => {
    for (let i = 0; i < 200; i++) expect(generateAnchorId()).toMatch(ANCHOR_ID_RE);
  });

  it("covers both ends of the alphabet", () => {
    expect(generateAnchorId(() => 0)).toBe("su-aaaaaa");
    expect(generateAnchorId(() => 0.999999)).toBe("su-999999");
  });

  it("skips taken IDs", () => {
    let call = 0;
    const random = () => (call++ < 6 ? 0 : 0.999999);
    expect(generateAnchorId(random, new Set(["su-aaaaaa"]))).toBe("su-999999");
  });
});

describe("isAnchorId", () => {
  it.each([
    ["su-k3x9qa", true],
    ["su-K3X9QA", false],
    ["su-k3x9q", false],
    ["su-k3x9qab", false],
    ["^su-k3x9qa", false],
    ["xy-k3x9qa", false],
  ])("%s -> %s", (id, ok) => expect(isAnchorId(id)).toBe(ok));
});

describe("findAnchorInLine", () => {
  it("finds an inline marker and the range to hide (incl. the space before it)", () => {
    const line = "planen. ^su-k3x9qa";
    expect(findAnchorInLine(line)).toEqual({ id: "su-k3x9qa", from: 7, to: line.length, ownLine: false });
  });

  it("finds an own-line marker", () => {
    expect(findAnchorInLine("^su-k3x9qa")).toEqual({ id: "su-k3x9qa", from: 0, to: 10, ownLine: true });
  });

  it("allows trailing whitespace", () => {
    expect(findAnchorInLine("- item ^su-abc123  ")?.id).toBe("su-abc123");
  });

  it("ignores foreign block IDs, markers mid-line and markers glued to text", () => {
    expect(findAnchorInLine("Text ^mein-anker")).toBeNull();
    expect(findAnchorInLine("Text ^su-abc123 more")).toBeNull();
    expect(findAnchorInLine("Text^su-abc123")).toBeNull();
    expect(findAnchorInLine("Text ^su-abc1234")).toBeNull();
  });
});
