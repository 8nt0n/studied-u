import { describe, expect, it } from "vitest";
import type { SessionPlan } from "../model/session";
import type { Task } from "../model/task";
import { insertPodcast, podcastsWanted } from "./plan";

const podcast = (id: string, stat: string): Task => ({
  id,
  type: "podcast",
  statIds: [stat],
  level: 0,
  estSeconds: 80,
  source: "ai",
  payload: { title: "T", points: [], turns: [], audio: `audio/${id}.mp3`, durationMs: 55_000, timing: [] },
});

const plan: SessionPlan = {
  kind: "daily",
  day: "2026-11-01",
  minutes: 10,
  items: [
    { task: "a", statIds: ["s1"], subject: "bio", topic: "t1", estSeconds: 30, type: "mc", level: 0 },
    { task: "b", statIds: ["s2", "s3"], subject: "mathe", topic: "t2", estSeconds: 30, type: "mc", level: 0 },
    { task: "c", statIds: ["s4"], subject: "mathe", topic: "t3", estSeconds: 30, type: "mc", level: 0 },
  ],
  subjects: [
    { id: "bio", name: "Bio", budgetSeconds: 60, topics: [{ id: "t1", name: "T1", budgetSeconds: 30 }] },
    {
      id: "mathe",
      name: "Mathe",
      budgetSeconds: 90,
      topics: [
        { id: "t2", name: "T2", budgetSeconds: 30 },
        { id: "t3", name: "T3", budgetSeconds: 30 },
      ],
    },
  ],
};

const base = { now: new Date("2026-11-01T12:00:00Z"), lastShown: new Map<string, number>(), flagged: new Set<string>(), hasAudio: () => true };

describe("insertPodcast", () => {
  it("goes right before the first task of a weak stat and grows the session by its length", () => {
    const out = insertPodcast(plan, { ...base, tasks: [podcast("p3", "s3"), podcast("p4", "s4")], weak: new Set(["s3", "s4"]) });
    expect(out.items.map((i) => i.task)).toEqual(["a", "p3", "b", "c"]);
    expect(out.items[1]).toMatchObject({ type: "podcast", subject: "mathe", topic: "t2", estSeconds: 80 });
    expect(out.minutes).toBe(12);
    expect(out.subjects!.map((s) => s.budgetSeconds)).toEqual([60, 170]);
    expect(out.subjects![1]!.topics.map((t) => t.budgetSeconds)).toEqual([110, 30]);
  });

  it("leaves the plan alone when no podcast fits", () => {
    const tasks = [podcast("p1", "s1")];
    const weak = new Set(["s1"]);
    expect(insertPodcast(plan, { ...base, tasks, weak: new Set() })).toBe(plan);
    expect(insertPodcast(plan, { ...base, tasks, weak, flagged: new Set(["p1"]) })).toBe(plan);
    expect(insertPodcast(plan, { ...base, tasks, weak, hasAudio: () => false })).toBe(plan);
    expect(insertPodcast(plan, { ...base, tasks, weak, lastShown: new Map([["p1", base.now.getTime() - 5 * 86_400_000]]) })).toBe(plan);
  });

  it("plays one again after a month", () => {
    const out = insertPodcast(plan, { ...base, tasks: [podcast("p1", "s1")], weak: new Set(["s1"]), lastShown: new Map([["p1", base.now.getTime() - 31 * 86_400_000]]) });
    expect(out.items[0]!.task).toBe("p1");
  });

  it("puts in one per session at most", () => {
    const once = insertPodcast(plan, { ...base, tasks: [podcast("p1", "s1"), podcast("p4", "s4")], weak: new Set(["s1", "s4"]) });
    expect(once.items.filter((i) => i.type === "podcast")).toHaveLength(1);
    expect(insertPodcast(once, { ...base, tasks: [podcast("p4", "s4")], weak: new Set(["s4"]) })).toBe(once);
  });
});

describe("podcastsWanted", () => {
  it("takes weak stats without a podcast, in plan order, up to the daily limit", () => {
    expect(podcastsWanted(plan, [podcast("p2", "s2")], new Set(["s4", "s3", "s2", "s1"]))).toEqual(["s1", "s3"]);
    expect(podcastsWanted(plan, [], new Set(["s4"]))).toEqual(["s4"]);
  });
});
