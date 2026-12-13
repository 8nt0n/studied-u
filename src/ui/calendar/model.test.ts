import { describe, expect, it } from "vitest";
import { fakeCalendar } from "../fake/calendar";
import { applyGrade, parseGrade, paramsForSquareTap, resolveSelection, squareByDate } from "./model";

const fresh = () => structuredClone(fakeCalendar);

describe("calendar model", () => {
  it("opens the exam panel from Home's event param", () => {
    const sel = resolveSelection(fresh(), { event: "exam-informatik-systeme" });
    expect(sel.mode).toBe("event");
    if (sel.mode === "event") expect(sel.event.title).toBe("Informatik Systeme Test");
  });

  it("shows the selector for a day with two events", () => {
    const sel = resolveSelection(fresh(), { day: "2026-10-14" });
    expect(sel.mode).toBe("selector");
    if (sel.mode === "selector") expect(sel.events).toHaveLength(2);
  });

  it("tapping the selected square again closes the panel", () => {
    const vm = fresh();
    const sel = resolveSelection(vm, { day: "2026-10-14" });
    expect(paramsForSquareTap(sel, sel.square!)).toEqual({});
    expect(paramsForSquareTap(resolveSelection(vm, {}), sel.square!)).toEqual({ day: "2026-10-14" });
  });

  it("accepts only 0-15 points", () => {
    expect(parseGrade("12")).toBe(12);
    expect(parseGrade("16")).toBeNull();
    expect(parseGrade("x")).toBeNull();
  });

  it("recolors a past exam square once all its exams are graded", () => {
    const vm = fresh();
    applyGrade(vm, "exam-mathe-klausur", 13);
    const square = squareByDate(vm.months, "2026-10-02");
    expect(square?.kind).not.toBe("grade-open");
    expect(square?.graded).toBe(true);
  });
});
