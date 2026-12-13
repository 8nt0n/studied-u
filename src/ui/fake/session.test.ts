import { describe, expect, it } from "vitest";
import type { TaskPayloads } from "../../core/model/task";
import { createFakeSessionService } from "./session";

describe("fake session service", () => {
  it("opens a fresh Daily and resumes it after leaving", async () => {
    const svc = createFakeSessionService();
    const first = await svc.open({});
    expect(first.step.state.cursor).toBe(0);
    svc.log(first.step.events);
    const again = await svc.open({});
    expect(again.step.state.resumed).toBe(true);
    expect(again.step.state.session).toBe(first.step.state.session);
  });

  it("jumps to a task type and to the results", async () => {
    const svc = createFakeSessionService();
    const at = await svc.open({ task: "numeric" });
    const item = at.step.state.plan.items[at.step.state.cursor!]!;
    expect(item.type).toBe("numeric");
    const done = await svc.open({ results: "1" });
    expect(done.step.state.ended).toBe("completed");
    const res = await svc.results(done.step.state);
    expect(res.totals.skipped).toBe(1);
    expect(res.totals.timedOut).toBe(1);
    expect(res.repeatly?.tasks.map((t) => t.reason)).toEqual(["skip", "timeout"]);
    expect(res.up.length).toBeGreaterThan(0);
    // 10 answered incl. the explain and podcast lessons; accuracy over the 10 graded attempts (mc wrong, cloze skipped, short timed out).
    expect(res.totals.answered).toBe(10);
    expect(res.totals.correct).toBe(7);
    expect(res.totals.accuracy).toBeCloseTo(7 / 10);
    // Wrong / skipped / timed-out stats are "Needs another look", never in Went up / down.
    expect(res.again.map((s) => s.id).sort()).toEqual(["su-dem002", "su-hob002", "su-vmo001"]);
    expect(res.up.some((s) => res.again.some((x) => x.id === s.id))).toBe(false);
    expect(res.down).toEqual([]);
  });

  it("shows the toast state with --state toast=1", async () => {
    const vm = await createFakeSessionService().open({ toast: "1" });
    expect(vm.elapsedMs).toBe(85_000);
  });

  it("grades calculations: right, with a sign mistake, without working, offline", async () => {
    const svc = createFakeSessionService();
    const vm = await svc.open({});
    const t = vm.tasks["demo-calc"]!;
    const p = t.payload as TaskPayloads["calc"];
    const working = "x^2 + 2x - 8 = 0\nx_{1,2} = -1 \\pm \\sqrt{1 + 8} = -1 \\pm 3\nx_1 = 2, x_2 = -4";
    const right = await svc.gradeCalc(p, t.statIds, { working, finals: ["-4", "2"], hints: 0 });
    expect(right.ok && right.score).toBe(1);
    const wrongWork = "x^2 + 2x - 8 = 0\nx_{1,2} = 1 \\pm 3\nx_1 = 4, x_2 = -2";
    const wrong = await svc.gradeCalc(p, t.statIds, { working: wrongWork, finals: ["4", "-2"], hints: 1 });
    if (!wrong.ok) throw new Error("expected a grade");
    expect(wrong.firstError?.excerpt).toBe("x_{1,2} = 1 \\pm 3");
    // 3 of 5 points; the wrong result's 60 % cap does not lower it further.
    expect(wrong.score).toBe(0.6);
    expect(wrong.caps).toEqual([]);
    // The steps of "Definitionslücken" were right: that stat keeps its own part.
    expect(wrong.parts["su-def001"]).toBe(0.75);
    const bare = await svc.gradeCalc(p, t.statIds, { working: "", finals: ["2", "-4"], hints: 0 });
    expect(bare.ok && bare.score).toBe(0.5);
    const svcOff = createFakeSessionService();
    await svcOff.open({ ai: "off" });
    const off = await svcOff.gradeCalc(p, t.statIds, { working: wrongWork, finals: ["4", "-2"], hints: 1 });
    expect(off.ok).toBe(false);
    // One hint (75 %) and a wrong result (60 %): at most Hard.
    expect(!off.ok && off.maxButton).toBe(2);
  });

  it("grades short answers by keywords, or offline", async () => {
    const svc = createFakeSessionService();
    const vm = await svc.open({});
    const p = vm.tasks["demo-short"]!.payload as { question: string; rubric: string[]; modelAnswer: string };
    const g = await svc.gradeShort(p, "Die Regierung wird gewählt und per Misstrauensvotum abberufen");
    expect(g).toMatchObject({ ok: true, score: 0.67 });
    await svc.open({ ai: "off" });
    expect((await svc.gradeShort(p, "x")).ok).toBe(false);
  });
});
