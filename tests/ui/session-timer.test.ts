import { describe, expect, it } from "vitest";
import {
  advance,
  answer,
  canTopUp,
  createTaskTimer,
  dismissToast,
  isRunning,
  isToastVisible,
  phase,
  progress,
  remainingMs,
  secondsLeft,
  skip,
  topUp,
  type TaskTimer,
} from "../../src/ui/session/timer";

/** Advances in small steps like the screen's ticker does. */
function run(timer: TaskTimer, ms: number, step = 250): TaskTimer {
  let t = timer;
  for (let done = 0; done < ms; done += step) t = advance(t, Math.min(step, ms - done));
  return t;
}

describe("task timer: budget", () => {
  it("starts with the task's estSeconds as budget", () => {
    const t = createTaskTimer(50);
    expect(remainingMs(t)).toBe(50_000);
    expect(secondsLeft(t)).toBe(50);
    expect(phase(t)).toBe("running");
    expect(progress(t)).toBe(0);
  });

  it("counts down and rounds the shown seconds up", () => {
    const t = advance(createTaskTimer(50), 14_200);
    expect(remainingMs(t)).toBe(35_800);
    expect(secondsLeft(t)).toBe(36);
    expect(progress(t)).toBeCloseTo(0.284);
  });

  it("can resume with time already used", () => {
    const t = createTaskTimer(50, { elapsedMs: 45_000 });
    expect(secondsLeft(t)).toBe(5);
    expect(phase(t)).toBe("warning");
  });

  it("ignores zero, negative and NaN steps", () => {
    const t = createTaskTimer(10);
    expect(advance(t, 0)).toBe(t);
    expect(advance(t, -5)).toBe(t);
    expect(advance(t, Number.NaN)).toBe(t);
  });
});

describe("task timer: toast", () => {
  it("is hidden above 5 s and shows at <= 5 s left", () => {
    let t = run(createTaskTimer(20), 14_999);
    expect(isToastVisible(t)).toBe(false);
    t = advance(t, 1);
    expect(remainingMs(t)).toBe(5_000);
    expect(phase(t)).toBe("warning");
    expect(isToastVisible(t)).toBe(true);
    expect(secondsLeft(t)).toBe(5);
  });

  it("adds +30 s on tap and hides the toast", () => {
    const warned = run(createTaskTimer(20), 16_000);
    const t = topUp(warned);
    expect(t.extended).toBe(true);
    expect(remainingMs(t)).toBe(34_000);
    expect(phase(t)).toBe("extended");
    expect(isToastVisible(t)).toBe(false);
  });

  it("tops up only once per task", () => {
    let t = topUp(run(createTaskTimer(20), 16_000));
    expect(topUp(t)).toBe(t);
    // Down at 5 s again: no second warning, no second top-up.
    t = run(t, 29_500);
    expect(secondsLeft(t)).toBe(5);
    expect(isToastVisible(t)).toBe(false);
    expect(canTopUp(t)).toBe(false);
    expect(remainingMs(topUp(t))).toBe(remainingMs(t));
  });

  it("does not top up before the warning", () => {
    const t = run(createTaskTimer(20), 5_000);
    expect(topUp(t)).toBe(t);
  });

  it("stays topped up when the task was already extended (resumed)", () => {
    const t = createTaskTimer(20, { extended: true, elapsedMs: 46_000 });
    expect(remainingMs(t)).toBe(4_000);
    expect(isToastVisible(t)).toBe(false);
    expect(topUp(t)).toBe(t);
  });

  it("swipe hides the toast while the time keeps running", () => {
    let t = dismissToast(run(createTaskTimer(20), 16_000));
    expect(isToastVisible(t)).toBe(false);
    expect(phase(t)).toBe("warning");
    t = run(t, 1_000);
    expect(isToastVisible(t)).toBe(false);
    expect(secondsLeft(t)).toBe(3);
  });

  it("swipe is a no-op while no toast is showing", () => {
    const t = run(createTaskTimer(20), 1_000);
    expect(dismissToast(t)).toBe(t);
  });
});

describe("task timer: end of task", () => {
  it("times out as skipped", () => {
    const t = run(createTaskTimer(20), 25_000);
    expect(remainingMs(t)).toBe(0);
    expect(secondsLeft(t)).toBe(0);
    expect(t.ended).toBe("timeout");
    expect(phase(t)).toBe("skipped");
    expect(isRunning(t)).toBe(false);
    expect(isToastVisible(t)).toBe(false);
    expect(progress(t)).toBe(1);
  });

  it("times out after the top-up too", () => {
    const t = run(topUp(run(createTaskTimer(20), 16_000)), 34_000);
    expect(phase(t)).toBe("skipped");
    expect(t.ended).toBe("timeout");
  });

  it("skips manually, from any running phase", () => {
    for (const elapsed of [1_000, 16_000]) {
      const t = skip(run(createTaskTimer(20), elapsed));
      expect(t.ended).toBe("skip");
      expect(phase(t)).toBe("skipped");
    }
    expect(phase(skip(topUp(run(createTaskTimer(20), 16_000))))).toBe("skipped");
  });

  it("answers", () => {
    const t = answer(run(createTaskTimer(20), 3_000));
    expect(phase(t)).toBe("answered");
    expect(secondsLeft(t)).toBe(17);
  });

  it("freezes once ended", () => {
    const skipped = skip(run(createTaskTimer(20), 3_000));
    expect(advance(skipped, 1_000)).toBe(skipped);
    expect(answer(skipped)).toBe(skipped);
    expect(topUp(skipped)).toBe(skipped);
    const answered = answer(createTaskTimer(20));
    expect(skip(answered)).toBe(answered);
  });
});
