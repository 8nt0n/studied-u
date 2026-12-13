// The core session/calendar types line up with the UI view models (checked by `npm run check`).
import { describe, expect, it } from "vitest";
import type { TimelineSubjectRow } from "../../src/core/session/results";
import type { SquareKind, TodoEntry } from "../../src/core/session/calendar";
import type { TimelineSubjectVM } from "../../src/ui/vm/session";
import type { DayKind } from "../../src/ui/vm/common";
import type { TodoItemVM } from "../../src/ui/vm/home";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

describe("view-model compatibility", () => {
  it("timeline rows are TimelineSubjectVMs, square kinds are DayKinds, TO-DO entries map to TodoItemVM", () => {
    const rowIsVm: TimelineSubjectRow extends TimelineSubjectVM ? true : false = true;
    const kinds: Same<SquareKind, DayKind> = true;
    const todo: Omit<TodoItemVM, "weekday" | "icon"> extends Omit<TodoEntry, "day"> ? true : false = true;
    expect([rowIsVm, kinds, todo]).toEqual([true, true, true]);
  });
});
