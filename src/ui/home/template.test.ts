import { describe, expect, it } from "vitest";
import { fieldAt, findFields, nextField, segmentText } from "./template";

const TEXT = "add [event] to my calendar at [time]";

describe("prompt templates", () => {
  it("finds the [bracket] fields with their ranges", () => {
    expect(findFields(TEXT)).toEqual([
      { start: 4, end: 11, label: "event" },
      { start: 30, end: 36, label: "time" },
    ]);
    expect(findFields("no [] fields [x\ny]")).toEqual([]);
  });

  it("segments the text so the runs join back to the input", () => {
    const segs = segmentText(TEXT);
    expect(segs.map((s) => s.text).join("")).toBe(TEXT);
    expect(segs.filter((s) => s.field).map((s) => s.text)).toEqual(["[event]", "[time]"]);
  });

  it("Tab cycles forward and Shift+Tab backwards, wrapping around", () => {
    const fields = findFields(TEXT);
    expect(nextField(fields, { start: 0, end: 0 })).toBe(fields[0]);
    expect(nextField(fields, { start: 4, end: 11 })).toBe(fields[1]);
    expect(nextField(fields, { start: 30, end: 36 })).toBe(fields[0]);
    expect(nextField(fields, { start: 30, end: 36 }, true)).toBe(fields[0]);
    expect(nextField(fields, { start: 4, end: 11 }, true)).toBe(fields[1]);
    expect(nextField([], { start: 0, end: 0 })).toBeNull();
  });

  it("a tap inside or at the edge of a field hits it", () => {
    const fields = findFields(TEXT);
    expect(fieldAt(fields, 6)).toBe(fields[0]);
    expect(fieldAt(fields, 11)).toBe(fields[0]);
    expect(fieldAt(fields, 20)).toBeNull();
  });
});
