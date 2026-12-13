import { describe, expect, it } from "vitest";
import {
  addDays,
  diffDays,
  fixedClock,
  isoWeek,
  parseDayStart,
  studyDay,
  studyDayEnd,
  studyDayStart,
  weekday,
} from "../../src/core/clock";

describe("study day (starts 04:00)", () => {
  it("counts the night until 04:00 to the day before", () => {
    expect(studyDay(new Date(2026, 9, 25, 1, 30))).toBe("2026-10-24");
    expect(studyDay(new Date(2026, 9, 25, 3, 59))).toBe("2026-10-24");
    expect(studyDay(new Date(2026, 9, 25, 4, 0))).toBe("2026-10-25");
    expect(studyDay(new Date(2026, 9, 25, 23, 59))).toBe("2026-10-25");
  });

  it("crosses month and year boundaries", () => {
    expect(studyDay(new Date(2026, 10, 1, 2, 0))).toBe("2026-10-31");
    expect(studyDay(new Date(2027, 0, 1, 0, 10))).toBe("2026-12-31");
  });

  it("honours other day starts", () => {
    expect(studyDay(new Date(2026, 9, 25, 5, 0), "06:30")).toBe("2026-10-24");
    expect(studyDay(new Date(2026, 9, 25, 0, 0), "00:00")).toBe("2026-10-25");
    expect(studyDay(new Date(2026, 9, 25, 5, 0), 300)).toBe("2026-10-25");
  });

  it("gives start and end of a study day", () => {
    expect(studyDayStart("2026-10-25")).toEqual(new Date(2026, 9, 25, 4, 0));
    expect(studyDayEnd("2026-10-25")).toEqual(new Date(2026, 9, 26, 4, 0));
    expect(studyDayStart("2026-10-25", "06:30")).toEqual(new Date(2026, 9, 25, 6, 30));
  });

  it("is DST-safe (Europe/Berlin, clocks go back on 25.10.2026)", () => {
    const old = process.env.TZ;
    process.env.TZ = "Europe/Berlin";
    try {
      // 03:30 happens twice that night; both belong to the 24th.
      expect(studyDay(new Date("2026-10-25T01:30:00Z"))).toBe("2026-10-24"); // 03:30 CEST
      expect(studyDay(new Date("2026-10-25T02:30:00Z"))).toBe("2026-10-24"); // 03:30 CET
      expect(studyDay(new Date("2026-10-25T03:00:00Z"))).toBe("2026-10-25"); // 04:00 CET
      const len = studyDayEnd("2026-10-24").getTime() - studyDayStart("2026-10-24").getTime();
      expect(len).toBe(25 * 3600_000);
    } finally {
      if (old === undefined) delete process.env.TZ;
      else process.env.TZ = old;
    }
  });
});

describe("day keys", () => {
  it("parses day start", () => {
    expect(parseDayStart("04:00")).toBe(240);
    expect(parseDayStart("23:15")).toBe(1395);
    expect(parseDayStart("nonsense")).toBe(240);
    expect(parseDayStart("25:00")).toBe(240);
  });

  it("adds and diffs days", () => {
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(diffDays("2026-10-23", "2026-10-26")).toBe(3);
    expect(diffDays("2026-10-26", "2026-10-23")).toBe(-3);
  });

  it("weekday and ISO week", () => {
    expect(weekday("2026-10-24")).toBe(6); // Saturday
    expect(weekday("2026-10-25")).toBe(0);
    expect(isoWeek("2026-10-23")).toBe("2026-W43");
    expect(isoWeek("2027-01-01")).toBe("2026-W53");
    expect(isoWeek("2026-01-01")).toBe("2026-W01");
  });

  it("fixed clock", () => {
    const c = fixedClock("2026-10-25T16:02:11Z");
    expect(c.now().toISOString()).toBe("2026-10-25T16:02:11.000Z");
    c.advance(1000);
    expect(c.now().toISOString()).toBe("2026-10-25T16:02:12.000Z");
  });
});
