import { describe, expect, it } from "vitest";
import type { LogEvent, LogEventInput } from "../../src/core/model/log";
import type { SessionPlan } from "../../src/core/model/session";
import {
  abort,
  current,
  dismissToast,
  extend,
  flag,
  passUnavailable,
  pause,
  resume,
  resumeSession,
  segmentRemainingMs,
  skip,
  startSession,
  submit,
  tick,
  unfinishedSessions,
  type RunnerState,
  type Step,
} from "../../src/core/session/runner";
import { masteryAroundSession, sessionResults, sessionTotals, timelineRows } from "../../src/core/session/results";
import { flaggedTasks } from "../../src/core/tasks/bank";

function plan(): SessionPlan {
  return {
    kind: "daily",
    day: "2026-10-26",
    id: "daily-2026-10-26",
    minutes: 3,
    subjects: [
      { id: "m", name: "Mathe", budgetSeconds: 100, topics: [{ id: "m/_/A", name: "A", budgetSeconds: 60 }, { id: "m/_/B", name: "B", budgetSeconds: 30 }] },
      { id: "b", name: "Bio", budgetSeconds: 80, topics: [{ id: "b/_/C", name: "C", budgetSeconds: 50 }] },
    ],
    items: [
      { task: "t1", statIds: ["s1"], subject: "m", topic: "m/_/A", estSeconds: 30, type: "flashcard", level: 1 },
      { task: "t2", statIds: ["s2", "s3"], subject: "m", topic: "m/_/A", estSeconds: 30, type: "match", level: 1 },
      { task: "t3", statIds: ["s4"], subject: "m", topic: "m/_/B", estSeconds: 30, type: "mc", level: 2 },
      { task: "t4", statIds: ["s5"], subject: "b", topic: "b/_/C", estSeconds: 30, type: "cloze", level: 1 },
      { task: "t5", statIds: ["s6"], subject: "b", topic: "b/_/C", estSeconds: 20, type: "mc", level: 0 },
    ],
  };
}

/** Collects the events of a chain of steps, stamping times one second apart. */
class Rec {
  events: LogEvent[] = [];
  private n = 0;
  constructor(public state: RunnerState) {}
  static start(p = plan()): Rec {
    const s = startSession(p);
    const r = new Rec(s.state);
    r.take(s.events);
    return r;
  }
  take(events: LogEventInput[]) {
    for (const e of events) this.events.push({ ...e, t: new Date(Date.UTC(2026, 9, 26, 10, 0, this.n++)).toISOString() } as LogEvent);
  }
  do(f: (s: RunnerState) => Step): this {
    const s = f(this.state);
    this.state = s.state;
    this.take(s.events);
    return this;
  }
}

describe("runner", () => {
  it("starts with session_start carrying the full plan and runs the first task", () => {
    const r = Rec.start();
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ ev: "session_start", session: "daily-2026-10-26", plan: { items: plan().items } });
    expect(current(r.state)).toMatchObject({ index: 0, secondsLeft: 30, phase: "running", toast: false });
  });

  it("answer → answer event with ratings from rateTask (flashcard = button, part scores per stat)", () => {
    const r = Rec.start();
    r.do((s) => tick(s, 10_000)).do((s) => submit(s, { score: 1, button: 4 }));
    expect(r.events[1]).toMatchObject({ ev: "answer", task: "t1", ratings: { s1: 4 }, score: 1, ms: 10_000, extended: false });
    r.do((s) => tick(s, 5_000)).do((s) => submit(s, { score: 0.5, partScores: { s2: 1, s3: 0 } }));
    expect(r.events[2]).toMatchObject({ ev: "answer", task: "t2", ratings: { s2: 3, s3: 1 } });
    expect(r.events[1]).not.toHaveProperty("mistake");
    expect(current(r.state)!.item.task).toBe("t3");
    // calc: the category of the first mistake goes into the event (repeated-mistake proposals).
    r.do((s) => submit(s, { score: 0.6, mistake: "Vorzeichen" }));
    expect(r.events[3]).toMatchObject({ ev: "answer", task: "t3", mistake: "Vorzeichen" });
  });

  it("toast at ≤ 5 s, +30 s once (extend event), swipe hides it", () => {
    const r = Rec.start();
    r.do((s) => tick(s, 24_000));
    expect(current(r.state)!.toast).toBe(false);
    r.do((s) => tick(s, 1_000));
    expect(current(r.state)).toMatchObject({ toast: true, canExtend: true, secondsLeft: 5 });
    r.do(dismissToast);
    expect(current(r.state)!.toast).toBe(false);
    r.do(extend);
    expect(r.events[1]).toMatchObject({ ev: "extend", task: "t1", seconds: 30 });
    expect(current(r.state)).toMatchObject({ secondsLeft: 35, extended: true, canExtend: false });
    r.do(extend).do((s) => tick(s, 31_000));
    expect(r.events).toHaveLength(2); // second extend ignored
    r.do((s) => submit(s, { score: 1 }));
    expect(r.events[2]).toMatchObject({ ev: "answer", extended: true, ms: 56_000 });
  });

  it("timeout → timeout event with statIds, no answer event; skip → skip event", () => {
    const r = Rec.start();
    r.do((s) => tick(s, 40_000));
    expect(r.events[1]).toEqual(expect.objectContaining({ ev: "timeout", task: "t1", statIds: ["s1"], ms: 30_000 }));
    r.do((s) => tick(s, 3_000)).do(skip);
    expect(r.events[2]).toEqual(expect.objectContaining({ ev: "skip", task: "t2", statIds: ["s2", "s3"], ms: 3_000 }));
    expect(r.events.filter((e) => e.ev === "answer")).toHaveLength(0);
  });

  it("subject time used up → next subject; unreached tasks get no event", () => {
    const r = Rec.start();
    // Mathe 100 s: t1 times out after extending (60 s), t2 times out (30 s) → 10 s left, t3 (30 s) doesn't fit.
    r.do((s) => tick(s, 26_000)).do(extend).do((s) => tick(s, 40_000));
    r.do((s) => tick(s, 30_000));
    expect(current(r.state)!.item.task).toBe("t4");
    expect(r.state.outcomes[2]).toMatchObject({ status: "unreached", ms: 0 });
    expect(r.events.some((e) => "task" in e && e.task === "t3")).toBe(false);
    expect(segmentRemainingMs(r.state, "m")).toBe(10_000);
  });

  it("a shorter task of the same subject still runs when a longer one doesn't fit", () => {
    const p = plan();
    p.items[3]!.estSeconds = 70;
    p.items[4]!.estSeconds = 10;
    p.subjects![1]!.budgetSeconds = 75;
    const r = Rec.start(p);
    r.do((s) => submit(s, { score: 1 })).do((s) => submit(s, { score: 1 })).do((s) => submit(s, { score: 1 }));
    r.do((s) => tick(s, 10_000)).do((s) => submit(s, { score: 1 })); // t4: 10 s used → 65 left, t5 fits
    expect(current(r.state)!.item.task).toBe("t5");
  });

  it("pause stops the clock; resume continues", () => {
    const r = Rec.start();
    r.state = pause(r.state);
    r.do((s) => tick(s, 60_000));
    expect(current(r.state)!.secondsLeft).toBe(30);
    r.state = resume(r.state);
    r.do((s) => tick(s, 10_000));
    expect(current(r.state)!.secondsLeft).toBe(20);
  });

  it("emits session_end completed after the last task; abort → completed false", () => {
    const r = Rec.start();
    for (let i = 0; i < 5; i++) r.do((s) => submit(s, { score: 1 }));
    expect(r.state.ended).toBe("completed");
    expect(r.events.at(-1)).toMatchObject({ ev: "session_end", completed: true, ms: 0 });
    expect(r.do((s) => submit(s, { score: 1 })).events.filter((e) => e.ev === "session_end")).toHaveLength(1);

    const a = Rec.start().do((s) => tick(s, 2_000)).do((s) => submit(s, { score: 1 })).do(abort);
    expect(a.events.at(-1)).toMatchObject({ ev: "session_end", completed: false, ms: 2_000 });
    expect(a.do(abort).events.filter((e) => e.ev === "session_end")).toHaveLength(1);
  });

  it("an empty plan ends right away", () => {
    const s = startSession({ ...plan(), items: [], subjects: [] });
    expect(s.events.map((e) => e.ev)).toEqual(["session_start", "session_end"]);
  });

  it("a plan without subject rows has no budgets", () => {
    const p = { ...plan(), subjects: undefined };
    const r = Rec.start(p);
    for (let i = 0; i < 5; i++) r.do((s) => tick(s, 30_000));
    expect(r.state.outcomes.every((o) => o?.status === "timeout")).toBe(true);
  });
});

describe("resumeSession", () => {
  it("rebuilds the exact state from the log after a crash", () => {
    const r = Rec.start();
    r.do((s) => tick(s, 26_000)).do(extend).do((s) => tick(s, 40_000)); // t1 timeout (extended)
    r.do((s) => tick(s, 30_000)); // t2 timeout → t3 unreached, t4 runs
    r.do((s) => tick(s, 4_000)).do((s) => submit(s, { score: 0.7 })); // t4
    r.do((s) => tick(s, 16_000)).do(extend); // t5 extended, then crash
    const back = resumeSession(r.events)!;
    expect(back.events).toEqual([]);
    expect(back.state.resumed).toBe(true);
    expect(back.state.outcomes).toEqual(r.state.outcomes);
    expect(back.state.usedMs).toEqual(r.state.usedMs);
    expect(current(back.state)).toMatchObject({ index: 4, extended: true, secondsLeft: 50 });

    // Continue the resumed session; its events extend the same log.
    const cont = new Rec(back.state);
    cont.do((s) => submit(s, { score: 1 }));
    expect(cont.events.map((e) => e.ev)).toEqual(["answer", "session_end"]);
    expect(resumeSession([...r.events, ...cont.events])).toBeNull();
  });

  it("writes the missing session_end when every task was done", () => {
    const r = Rec.start();
    for (let i = 0; i < 5; i++) r.do((s) => submit(s, { score: 1 }));
    const events = r.events.filter((e) => e.ev !== "session_end");
    const back = resumeSession(events)!;
    expect(back.events).toEqual([expect.objectContaining({ ev: "session_end", completed: true })]);
  });

  it("finds unfinished sessions by day; aborted ones only on request or by id", () => {
    const a = Rec.start().do((s) => submit(s, { score: 1 })).do(abort);
    expect(unfinishedSessions(a.events)).toEqual([]);
    expect(unfinishedSessions(a.events, { includeAborted: true }).map((p) => p.id)).toEqual(["daily-2026-10-26"]);
    expect(resumeSession(a.events, { session: "daily-2026-10-26" })!.state.cursor).toBe(1);
    expect(resumeSession(Rec.start().events, { day: "2026-10-27" })).toBeNull();
  });
});

describe("results", () => {
  it("totals, before → after per stat, Repeatly offer, timeline rows", () => {
    const r = Rec.start();
    r.do((s) => tick(s, 10_000)).do((s) => submit(s, { score: 1, button: 3 })); // t1 s1
    r.do((s) => tick(s, 30_000)); // t2 timeout s2 s3
    r.do((s) => tick(s, 5_000)).do(skip); // t3 skip s4

    const rows = timelineRows(r.state);
    expect(rows[0]).toMatchObject({ id: "m", state: "done", remainingSeconds: 0 });
    expect(rows[0]!.topics.map((t) => t.state)).toEqual(["done", "done"]);
    expect(rows[1]).toMatchObject({ id: "b", state: "active", remainingSeconds: 80 });
    r.do((s) => tick(s, 12_000));
    expect(timelineRows(r.state)[1]).toMatchObject({ remainingSeconds: 68, topics: [{ state: "active", remainingSeconds: 38 }] });
    r.do((s) => submit(s, { score: 0.5 })).do((s) => submit(s, { score: 0 }));

    const t = sessionTotals(r.state);
    expect(t).toMatchObject({ planned: 5, answered: 3, skipped: 1, timedOut: 1, unreached: 0, correct: 1, ms: 57_000 });
    expect(t.accuracy).toBeCloseTo(1 / 5);
    expect(t.meanScore).toBeCloseTo(0.5);

    const m = masteryAroundSession(r.events, r.state.session, { now: new Date("2026-10-26T10:10:00Z"), retention: { core: 0.9, detail: 0.85 } });
    const res = sessionResults(r.state, m.before, m.after);
    expect(res.stats.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(res.stats.every((s) => s.before === 0)).toBe(true);
    expect(res.up[0]!.id).toBe("s1"); // Good beats Again
    expect(res.repeatly).toEqual({
      fromSession: "daily-2026-10-26",
      statIds: ["s2", "s3", "s4"],
      tasks: [
        { task: "t2", statIds: ["s2", "s3"], reason: "timeout" },
        { task: "t3", statIds: ["s4"], reason: "skip" },
      ],
    });
  });

  it("no Repeatly offer without skips; unreached stats are not in the results", () => {
    const r = Rec.start();
    r.do((s) => tick(s, 26_000)).do(extend).do((s) => tick(s, 40_000));
    for (let i = 0; i < 3; i++) r.do((s) => tick(s, 15_000)).do((s) => submit(s, { score: 1 }));
    const res = sessionResults(r.state, () => 0, () => 0.3);
    expect(res.stats.map((s) => s.id)).not.toContain("s4");
    expect(res.down).toEqual([]);
    expect(res.repeatly!.statIds).toEqual(["s1"]);
  });
});

describe("passUnavailable (review fix: a missing task must not time out)", () => {
  it("passes tasks the device can't show as unreached, without events, and keeps the rest", () => {
    const r = Rec.start();
    const step = passUnavailable(r.state, (id) => id !== "t1" && id !== "t2");
    expect(step.events).toEqual([]);
    expect(step.state.outcomes.slice(0, 2).map((o) => o?.status)).toEqual(["unreached", "unreached"]);
    expect(current(step.state)?.item.task).toBe("t3");
    expect(passUnavailable(step.state, () => true).state).toBe(step.state);
  });
  it("ends the session when nothing is left", () => {
    const step = passUnavailable(Rec.start().state, () => false);
    expect(step.state.ended).toBe("completed");
    expect(step.events.map((e) => e.ev)).toEqual(["session_end"]);
  });
});

describe("results: Needs another look (fix: failed stats never under Went up)", () => {
  it("puts skipped, timed-out and Again-rated stats in `again`, even when a first Again lifted them from 0", () => {
    const r = Rec.start();
    r.do(skip); // t1: s1
    r.do((s) => submit(s, { score: 0.2 })); // t2: s2, s3 → Again
    r.do((s) => tick(s, 15_000)).do((s) => submit(s, { score: 1 })); // t3: s4 passes
    r.do((s) => tick(s, 100_000)); // t4 times out: s5
    const res = sessionResults(r.state, () => 0, () => 0.2);
    expect(res.again.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s5"]);
    expect(res.up.map((s) => s.id)).toEqual(["s4"]);
    expect(res.down).toEqual([]);
  });
});

describe("flag button (plan §4.3)", () => {
  it("closes the running task without a rating: no Again, no Repeatly, its stats not in the results", () => {
    const r = Rec.start();
    r.do((s) => tick(s, 4_000)).do((s) => flag(s, "wrong"));
    expect(r.events[1]).toEqual(expect.objectContaining({ ev: "flag_task", task: "t1", reason: "wrong", session: "daily-2026-10-26", ms: 4_000 }));
    expect(r.state.outcomes[0]).toEqual({ status: "flag", ms: 4_000, extended: false });
    expect(current(r.state)).toMatchObject({ index: 1 });
    for (let i = 0; i < 4; i++) r.do((s) => submit(s, { score: 1 }));
    expect(sessionTotals(r.state)).toMatchObject({ planned: 5, answered: 4, skipped: 0, timedOut: 0, flagged: 1, correct: 4, accuracy: 1 });
    const res = sessionResults(r.state, () => 0, () => 0.3);
    expect(res.stats.map((s) => s.id)).not.toContain("s1");
    expect(res.again).toEqual([]);
    expect(res.repeatly).toBeNull();
    expect(flaggedTasks(r.events).get("t1")).toMatchObject({ reason: "wrong" });
  });

  it("resume rebuilds a flagged task; a flag on an answered task (no session) leaves the run alone", () => {
    const r = Rec.start();
    r.do((s) => tick(s, 4_000)).do((s) => flag(s, "unclear"));
    r.do((s) => submit(s, { score: 1 }));
    r.take([{ ev: "flag_task", task: "t2", reason: "too_easy" }]); // from the feedback bar
    const back = resumeSession(r.events)!;
    expect(back.state.outcomes).toEqual(r.state.outcomes);
    expect(current(back.state)).toMatchObject({ index: 2 });
    expect([...flaggedTasks(r.events).keys()]).toEqual(["t1", "t2"]);
  });

  it("flagging the last task ends the session; nothing happens after the end", () => {
    const r = Rec.start();
    for (let i = 0; i < 4; i++) r.do((s) => submit(s, { score: 1 }));
    r.do((s) => flag(s, "other"));
    expect(r.events.at(-1)).toEqual(expect.objectContaining({ ev: "session_end", completed: true }));
    expect(flag(r.state, "other").events).toEqual([]);
  });
});
