import { describe, expect, it } from "vitest";
import type { SessionPlan } from "../../core/model/session";
import { skip, startSession, submit, tick } from "../../core/session/runner";
import { demoPlan } from "../fake/session";
import { layoutTimeline, progressEnd } from "./layout";
import { sessionTimeline } from "./live";

describe("live timeline", () => {
  it("starts with the first subject and topic running", () => {
    const { state } = startSession(demoPlan(), "s");
    const live = sessionTimeline(state);
    expect(live.subjects.map((s) => s.state)).toEqual(["active", "pending", "pending"]);
    expect(live.subjects[0]!.topics[0]!.state).toBe("active");
    expect(live.subjectLabels[1]).toBe("4:35 min");
    expect(live.activeProgress).toBe(0);
  });

  it("counts the running topic down and fills the green line", () => {
    let { state } = startSession(demoPlan(), "s");
    state = tick(state, 45_000).state;
    const live = sessionTimeline(state);
    // Spiralmodell = label 90 s + html 60 s; the green line runs by the subject's time.
    expect(live.topicLabels[0]![0]).toBe("1:45min");
    expect(live.activeProgress).toBeCloseTo(45 / demoPlan().subjects![0]!.budgetSeconds);
  });

  it("marks finished topics done", () => {
    let { state } = startSession(demoPlan(), "s");
    state = submit(state, { score: 1 }).state;
    state = skip(state).state;
    const live = sessionTimeline(state);
    expect(live.subjects[0]!.topics.map((t) => t.state)).toEqual(["done", "active", "pending"]);
    expect(live.topicLabels[0]![0]).toBe("0:00min");
  });

  it("lists same-named topics once and only moves the line down when a Focus switches topics", () => {
    // A Focus on one note: every stat is its own topic, all called like the note, and the tasks go by level, not by topic.
    const item = (task: string, topic: string) => ({ task, statIds: [], subject: "focus", topic, estSeconds: 60 });
    const plan: SessionPlan = {
      kind: "focus",
      day: "2026-12-13",
      minutes: 5,
      items: [item("t1", "a"), item("t2", "c"), item("t3", "b"), item("t4", "a")],
      subjects: [
        {
          id: "focus",
          name: "Weimarer Republik",
          budgetSeconds: 300,
          topics: [
            { id: "a", name: "Weimarer Republik", budgetSeconds: 120 },
            { id: "b", name: "Weimarer Republik", budgetSeconds: 60 },
            { id: "c", name: "Inflation 1923", budgetSeconds: 60 },
          ],
        },
      ],
    };
    let { state } = startSession(plan, "s");
    const seen: number[] = [];
    const look = () => {
      const live = sessionTimeline(state);
      seen.push(progressEnd(layoutTimeline(live.subjects), live.activeProgress) ?? -1);
      return live;
    };
    const first = look();
    expect(first.subjects[0]!.topics.map((t) => [t.name, t.budgetSeconds, t.state])).toEqual([
      ["Weimarer Republik", 180, "active"],
      ["Inflation 1923", 60, "pending"],
    ]);
    for (let k = 0; k < 4; k++) {
      state = tick(state, 30_000).state;
      look();
      state = submit(state, { score: 1 }).state;
      look();
    }
    expect(look().subjects[0]!.topics.map((t) => t.state)).toEqual(["done", "done"]);
    // Where the green line ends, after every tick and answer: it never moves up.
    for (let k = 1; k < seen.length; k++) expect(seen[k]!).toBeGreaterThanOrEqual(seen[k - 1]!);
    expect(seen[seen.length - 1]).toBe(layoutTimeline(sessionTimeline(state).subjects).trackBottom);
  });
});
