import { describe, expect, it } from "vitest";
import { parseEventFileName, parseEventFrontmatter } from "../../src/core/model/event";

describe("event notes", () => {
  it("parses frontmatter", () => {
    expect(parseEventFrontmatter({ type: "exam", date: "2026-10-26", subject: "informatik", grade: null, scope: ["k3x9qa", "p0d1zz"] })).toEqual({
      type: "exam",
      date: "2026-10-26",
      subject: "informatik",
      grade: null,
      scope: ["k3x9qa", "p0d1zz"],
    });
    expect(parseEventFrontmatter({ type: "event", date: "2026-11-02", grade: "12" })).toEqual({ type: "event", date: "2026-11-02", grade: 12 });
    expect(parseEventFrontmatter({ type: "exam", date: "26.10.2026" })).toBeNull();
    expect(parseEventFrontmatter({ date: "2026-10-26" })).toBeNull();
    expect(parseEventFrontmatter({ type: "exam", date: "2026-10-26", grade: 17 })!.grade).toBeNull();
  });

  it("parses file names", () => {
    expect(parseEventFileName("Studied.u/Events/2026-10-26 Informatik Systeme Test.md")).toEqual({ date: "2026-10-26", title: "Informatik Systeme Test" });
    expect(parseEventFileName("Events/notes.md")).toBeNull();
  });
});
