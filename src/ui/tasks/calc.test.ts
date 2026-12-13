import { describe, expect, it } from "vitest";
import { capNotes, insertKey, looksLikeMath, markedSegments, maxButtonNote, previewLine } from "./calc";

describe("calc screen helpers", () => {
  it("inserts a key over the selection and puts the cursor in the first slot", () => {
    expect(insertKey("x = ", 4, 4, { insert: "\\frac{‸}{}" })).toEqual({ value: "x = \\frac{}{}", caret: 10 });
    expect(insertKey("2x", 1, 2, { insert: " \\cdot " })).toEqual({ value: "2 \\cdot ", caret: 8 });
  });

  it("tells formulas from text", () => {
    expect(looksLikeMath("x^2 + 2x - 8 = 0")).toBe(true);
    expect(looksLikeMath("\\frac{1}{2} \\cdot \\sqrt{3}")).toBe(true);
    expect(looksLikeMath("Nenner prüfen")).toBe(false);
    expect(looksLikeMath("also gilt x = 2")).toBe(false);
  });

  it("builds the preview line by line", () => {
    expect(previewLine("x^2 = 4")).toBe("$x^2 = 4$");
    expect(previewLine("Zähler null setzen: x^2 - 4 = 0")).toBe("Zähler null setzen: $x^2 - 4 = 0$");
    expect(previewLine("also $x = 2$")).toBe("also $x = 2$");
    expect(previewLine("Probe stimmt")).toBe("Probe stimmt");
  });

  it("marks the first mistake", () => {
    expect(markedSegments("ab cd ef", { start: 3, end: 5 })).toEqual([
      { text: "ab ", mark: false },
      { text: "cd", mark: true },
      { text: " ef", mark: false },
    ]);
    expect(markedSegments("ab", null)).toEqual([{ text: "ab", mark: false }]);
  });

  it("explains the caps", () => {
    expect(capNotes(["final", "hints"], 1)).toEqual(["Result wrong: at most 60 %.", "1 hint used: at most 75 %."]);
    expect(capNotes([], 0)).toEqual([]);
    expect(maxButtonNote(2, true)).toBe("With 2 hints and a wrong result, the best rating is capped.");
    expect(maxButtonNote(0, false)).toBe("");
  });
});
