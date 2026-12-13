// Regression tests for the Phase 3 review (frontmatter edge cases, day boundaries, attachment names, scopes).
import { describe, expect, it } from "vitest";
import { createEmptyCard, State } from "ts-fsrs";
import { attachmentFileName, liveScope, parseEventNote, safeTitle, splitFrontmatter, subjectsForScope, upcomingEvents, type EventRecord } from "../../src/core/events";
import { examReadiness } from "../../src/core/fsrs/model";

const ev = (date: string, title = "Test"): EventRecord => ({ id: `${date} ${title}`, path: `Events/${date} ${title}.md`, title, body: "", type: "exam", date, grade: null, scope: [] });

describe("phase 3 review fixes", () => {
  it("frontmatter only ends at a line that is exactly ---", () => {
    const r = splitFrontmatter("---\nnote: siehe x---\ntype: exam\n---\nBody");
    expect(r.yaml).toBe("note: siehe x---\ntype: exam");
    expect(r.body).toBe("Body");
    expect(splitFrontmatter("---\n---\nBody")).toEqual({ yaml: "", body: "Body" });
    const e = parseEventNote("Events/2026-11-02 T.md", "---\nnote: a---\ntype: exam\ndate: 2026-11-02\ngrade: 9\n---\nX");
    expect(e?.type).toBe("exam");
    expect(e?.grade).toBe(9);
  });

  it("an empty or fractional grade is not a grade", () => {
    expect(parseEventNote("Events/2026-11-02 T.md", '---\ntype: exam\ndate: 2026-11-02\ngrade: ""\n---\n')?.grade).toBeNull();
    expect(parseEventNote("Events/2026-11-02 T.md", "---\ntype: exam\ndate: 2026-11-02\ngrade: 11.5\n---\n")?.grade).toBeNull();
  });

  it("Upcoming counts days by the calendar date when given the time (00:30 on the exam day = 0 days)", () => {
    const at = new Date(2026, 10, 2, 0, 30); // 02.11. 00:30, still study day 01.11.
    expect(upcomingEvents([ev("2026-11-02")], at)[0]?.daysLeft).toBe(0);
    expect(upcomingEvents([ev("2026-11-01")], at)).toEqual([]);
  });

  it("attachment and title names are NFC, so an NFD file name collides with the stored NFC one", () => {
    const nfd = "Prüfung.png".normalize("NFD");
    const first = attachmentFileName("2026-10-20 Mathe", nfd, new Set());
    expect(first).toBe("2026-10-20 Mathe - Prüfung.png".normalize("NFC"));
    expect(attachmentFileName("2026-10-20 Mathe", nfd, new Set([first]))).toBe("2026-10-20 Mathe - Prüfung (2).png");
    expect(safeTitle("Bio Prüfung".normalize("NFD"))).toBe("Bio Prüfung");
  });

  it("deleted stats in a scope do not pull the readiness down", () => {
    const card = { ...createEmptyCard(new Date(2026, 9, 1)), state: State.Review, stability: 30, last_review: new Date(2026, 9, 25) };
    const snap = { states: new Map([["a", { card, reviews: 3, lastRating: null, seeded: false }]]), count: 0, hash: 0, seedKey: "", resumed: false };
    const scope = liveScope(["a", "deleted"], new Set(["a", "b"]));
    expect(scope).toEqual(["a"]);
    expect(examReadiness(snap as never, scope, new Date(2026, 10, 2))).toBeGreaterThan(0.9);
  });

  it("an exam whose subject matches no subject offers all subjects in the scope editor", () => {
    const all = [{ id: "mathe" }, { id: "bio" }];
    expect(subjectsForScope(all, "mathe")).toEqual([{ id: "mathe" }]);
    expect(subjectsForScope(all, "Mathe LK")).toEqual(all);
    expect(subjectsForScope(all, undefined)).toEqual(all);
  });
});
