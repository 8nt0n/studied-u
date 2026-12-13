import { describe, expect, it } from "vitest";
import {
  appendEmbeds,
  attachmentFileName,
  descriptionOf,
  embedsOf,
  eventIdsByDay,
  eventsBetween,
  eventsOn,
  examDays,
  isEventNotePath,
  isIsoDate,
  needsGrade,
  newEventNote,
  parseEventNote,
  parseFrontmatterYaml,
  parseGradeInput,
  safeTitle,
  serializeEventNote,
  splitFrontmatter,
  upcomingEvents,
  validateNewEvent,
  type EventRecord,
} from "../../src/core/events";

const PLAN_EXAMPLE = `---
type: exam          # exam | event
date: 2026-10-26
subject: informatik
grade:              # Notenpunkte 0–15, filled in after the exam
scope: [k3x9qa, p0d1zz]
---
Es kommt alles zum Kapitel „Software-Engineering“ dran
`;

describe("event note parsing", () => {
  it("reads the plan's example (inline list, comments, empty grade)", () => {
    const e = parseEventNote("Studied.u/Events/2026-10-26 Informatik Systeme Test.md", PLAN_EXAMPLE)!;
    expect(e).toMatchObject({
      id: "2026-10-26 Informatik Systeme Test",
      title: "Informatik Systeme Test",
      type: "exam",
      date: "2026-10-26",
      subject: "informatik",
      grade: null,
      scope: ["k3x9qa", "p0d1zz"],
    });
    expect(e.body).toBe("Es kommt alles zum Kapitel „Software-Engineering“ dran");
  });

  it("reads what processFrontMatter writes (block lists, grade number, quoted strings)", () => {
    const text = `---\ntype: exam\ndate: "2026-10-02"\nsubject: mathe\ngrade: 11\nscope:\n  - a1\n  - "b2"\n---\nBody`;
    const e = parseEventNote("Events/2026-10-02 Mathe Klausur.md", text)!;
    expect(e.grade).toBe(11);
    expect(e.scope).toEqual(["a1", "b2"]);
    expect(e.date).toBe("2026-10-02");
  });

  it("rejects notes that are not events", () => {
    expect(parseEventNote("Events/2026-10-26 X.md", "no frontmatter")).toBeNull();
    expect(parseEventNote("Events/2026-10-26 X.md", "---\ntype: note\ndate: 2026-10-26\n---\n")).toBeNull();
    expect(parseEventNote("Events/Notes.md", PLAN_EXAMPLE)).toBeNull();
    // metadataCache frontmatter wins when given
    expect(parseEventNote("Events/2026-10-26 X.md", "", { type: "event", date: "2026-10-26" })?.type).toBe("event");
  });

  it("splits frontmatter and ignores nested maps", () => {
    expect(splitFrontmatter("plain")).toEqual({ yaml: null, body: "plain" });
    expect(parseFrontmatterYaml("a: 1\nmeta:\n  x: 2\nb: [ ]\nc: 'it''s'")).toEqual({ a: 1, meta: null, b: [], c: "it's" });
  });

  it("serialize → parse round trip", () => {
    const text = serializeEventNote({ type: "exam", date: "2026-11-03", subject: "chemie", grade: null, scope: ["s1", "s2"] }, "Über 1.3-2.1\n");
    expect(text).toBe("---\ntype: exam\ndate: 2026-11-03\nsubject: chemie\ngrade:\nscope:\n  - s1\n  - s2\n---\nÜber 1.3-2.1\n");
    const e = parseEventNote("Events/2026-11-03 Chemie Test.md", text)!;
    expect(e).toMatchObject({ grade: null, scope: ["s1", "s2"], subject: "chemie", body: "Über 1.3-2.1" });
    expect(serializeEventNote({ type: "event", date: "2026-11-03", grade: 9 }, "")).toBe("---\ntype: event\ndate: 2026-11-03\ngrade: 9\nscope: []\n---\n");
  });
});

describe("file names and new events", () => {
  it("cleans titles and builds the path", () => {
    expect(safeTitle("  Bio: Test #2 [neu] ")).toBe("Bio Test 2 neu");
    expect(newEventNote({ title: "Bio / Genetik", date: "2026-11-20", type: "exam", subject: "bio", description: "Kapitel 3" })).toEqual({
      path: "Events/2026-11-20 Bio Genetik.md",
      text: "---\ntype: exam\ndate: 2026-11-20\nsubject: bio\ngrade:\nscope: []\n---\nKapitel 3\n",
    });
    expect(isEventNotePath("Events/2026-11-20 Bio Genetik.md")).toBe(true);
    expect(isEventNotePath("Events/attachments/x.md")).toBe(false);
    expect(isEventNotePath("Events/2026-11-20 x.pdf")).toBe(false);
  });

  it("validates input", () => {
    expect(validateNewEvent({ title: "Test", date: "2026-02-30", type: "exam", subject: "x" })).toEqual(["Enter a valid date."]);
    expect(validateNewEvent({ title: " ", date: "2026-02-03", type: "exam" })).toEqual(["Enter a title.", "Pick the exam's subject."]);
    expect(validateNewEvent({ title: "Fahrt", date: "2026-02-03", type: "event" })).toEqual([]);
    expect(validateNewEvent({ title: "Fahrt", date: "2026-02-03", type: "event" }, new Set(["2026-02-03 Fahrt"]))).toHaveLength(1);
    expect(isIsoDate("2028-02-29")).toBe(true);
  });

  it("attachments: unique names, embeds appended once, description without embeds", () => {
    const taken = new Set(["E - scan.pdf"]);
    expect(attachmentFileName("E", "scan.pdf", taken)).toBe("E - scan (2).pdf");
    expect(attachmentFileName("E", "a/b:c.jpg", new Set())).toBe("E - a b c.jpg");
    const t1 = appendEmbeds("---\ntype: exam\n---\nText", ["S/Events/attachments/E - scan.pdf"]);
    expect(t1).toBe("---\ntype: exam\n---\nText\n\n![[S/Events/attachments/E - scan.pdf]]\n");
    expect(appendEmbeds(t1, ["S/Events/attachments/E - scan.pdf"])).toBe(t1);
    const body = "Text\n\n![[S/Events/attachments/E - scan.pdf]]\n![[a.png|300]]";
    expect(embedsOf(body)).toEqual(["S/Events/attachments/E - scan.pdf", "a.png"]);
    expect(descriptionOf(body)).toBe("Text");
  });
});

describe("queries", () => {
  const ev = (id: string, date: string, type: "exam" | "event" = "exam", grade: number | null = null): EventRecord => ({
    id: `${date} ${id}`,
    title: id,
    path: `Events/${date} ${id}.md`,
    body: "",
    type,
    date,
    grade,
  });
  const all = [ev("B", "2026-10-26"), ev("A", "2026-10-26", "event"), ev("C", "2026-10-02", "exam", 12), ev("D", "2026-10-14"), ev("E", "2026-12-01")];

  it("by day, range, ids per day, exams", () => {
    expect(eventsOn(all, "2026-10-26").map((e) => e.title)).toEqual(["A", "B"]);
    expect(eventsBetween(all, "2026-10-01", "2026-10-31").map((e) => e.title)).toEqual(["C", "D", "A", "B"]);
    expect(eventIdsByDay(all).get("2026-10-26")).toEqual(["2026-10-26 A", "2026-10-26 B"]);
    expect(examDays(all)).toContainEqual({ date: "2026-10-02", grade: 12 });
    expect(examDays(all).some((e) => e.date === "2026-10-26" && e.grade === null)).toBe(true);
  });

  it("upcoming with days left, grade needed for past exams only", () => {
    expect(upcomingEvents(all, "2026-10-26", { within: 30 }).map((u) => [u.event.title, u.daysLeft])).toEqual([
      ["A", 0],
      ["B", 0],
    ]);
    expect(upcomingEvents(all, "2026-10-27").map((u) => u.daysLeft)).toEqual([35]);
    expect(needsGrade(all[3]!, "2026-10-26")).toBe(true);
    expect(needsGrade(all[2]!, "2026-10-26")).toBe(false);
    expect(needsGrade(all[1]!, "2026-10-27")).toBe(false);
    expect(parseGradeInput(" 7 ")).toBe(7);
    expect(parseGradeInput("16")).toBeNull();
    expect(parseGradeInput("1.5")).toBeNull();
  });
});
