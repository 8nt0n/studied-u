import { describe, expect, it } from "vitest";
import { fakeReviewNotes } from "../fake/review";
import { acceptPlan, cleanStats, sameStats, selectedNote, statCount } from "./model";

describe("review model", () => {
  it("selects the note from the param or falls back to the first", () => {
    expect(selectedNote(fakeReviewNotes, fakeReviewNotes[1]!.file)?.title).toBe("RAID");
    expect(selectedNote(fakeReviewNotes, "gone.md")?.title).toBe("Vorgehensmodelle");
    expect(selectedNote([], undefined)).toBeNull();
  });

  it("cleans stats and rejects blocks without any", () => {
    expect(cleanStats([{ text: "  a \n b ", kind: "fakt", tier: "core" }, { text: " ", kind: "fakt", tier: "core" }])).toEqual([{ text: "a b", kind: "fakt", tier: "core" }]);
    const blocks = [
      { hash: "x", kind: "paragraph", text: "", headingPath: [], stats: [{ text: "s", kind: "fakt" as const, tier: "core" as const }] },
      { hash: "y", kind: "paragraph", text: "", headingPath: [], stats: [{ text: "  ", kind: "fakt" as const, tier: "core" as const }] },
    ];
    expect(acceptPlan(blocks)).toEqual({ accept: ["x"], reject: ["y"] });
  });

  it("counts and compares", () => {
    expect(statCount(fakeReviewNotes)).toBe(9);
    const s = fakeReviewNotes[0]!.blocks[0]!.stats;
    expect(sameStats(s, structuredClone(s))).toBe(true);
    expect(sameStats(s, [{ ...s[0]!, tier: "detail" }, s[1]!])).toBe(false);
  });
});
