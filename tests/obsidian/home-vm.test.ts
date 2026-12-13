import { describe, expect, it } from "vitest";
import { addMonths, calendarMonths, monthVM, upcomingVM } from "../../src/obsidian/home-vm";

describe("calendar months and squares", () => {
  it("from the first active month to two months ahead; earlier events extend it (≤ 12 months back)", () => {
    expect(addMonths("2026-11", 2)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(calendarMonths("2026-10-26", "2026-09-03")).toEqual(["2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(calendarMonths("2026-10-26", null)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(calendarMonths("2026-10-26", null, ["2026-08-30", "2020-01-01"])).toEqual(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  });

  it("exam squares: purple ahead, orange before the first active day, event ids on the day, no score ahead", () => {
    const m = monthVM("2026-10-26", new Map(), "2026-10-20", [{ date: "2026-10-02", grade: null }, { date: "2026-10-28", grade: null }], {
      eventIds: new Map([["2026-10-28", ["2026-10-28 Test"]]]),
    });
    const sq = m.rows.flat();
    expect(sq[1]!.kind).toBe("grade-open");
    expect(sq[2]!.kind).toBe("future");
    expect(sq[25]!.kind).toBe("today");
    expect(sq[27]).toMatchObject({ kind: "exam", eventIds: ["2026-10-28 Test"] });
    const graded = monthVM("2026-10-26", new Map(), null, [{ date: "2026-10-02", grade: 14 }]).rows[0]![1]!;
    expect(graded).toMatchObject({ kind: "g4", graded: true });
    expect(monthVM("2026-10-26", new Map(), "2026-10-01", [], { key: "2026-11" }).score).toBeNull();
  });

  it("upcoming rows", () => {
    expect(upcomingVM([{ event: { id: "2026-10-26 Informatik Systeme Test", title: "Informatik Systeme Test", date: "2026-10-26", type: "exam" }, daysLeft: 3 }])).toEqual([
      { id: "upcoming-2026-10-26 Informatik Systeme Test", eventId: "2026-10-26 Informatik Systeme Test", title: "Informatik Systeme Test", daysLeft: 3, weekday: "Monday", date: "2026-10-26", dateLabel: "26.10.2026" },
    ]);
  });

  it("upcoming rows mark exams with a quiz pack", () => {
    const items = [
      { event: { id: "2026-12-03 Bio Klausur", title: "Bio Klausur", date: "2026-12-03", type: "exam" }, daysLeft: 6 },
      { event: { id: "2026-12-04 Mathe", title: "Mathe", date: "2026-12-04", type: "exam" }, daysLeft: 7 },
    ];
    expect(upcomingVM(items, new Set(["2026-12-03 Bio Klausur"])).map((u) => u.pack ?? false)).toEqual([true, false]);
  });
});
