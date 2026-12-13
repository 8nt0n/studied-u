import { describe, expect, it } from "vitest";
import { createEmptyCard, State } from "ts-fsrs";
import { fixedClock } from "../../src/core/clock";
import { examReadiness, fsrsMastery, masteryAt, replayLog, retrievabilityAt, snapshotFromJson, snapshotToJson, statSeeds } from "../../src/core/fsrs/model";
import { srToFsrs } from "../../src/core/import/cards";
import type { DeviceLogEvent, LogEvent, Rating } from "../../src/core/model/log";
import { groupMastery } from "../../src/core/stats/mastery";
import { LogWriter, readMergedLog } from "../../src/core/storage/log";
import { MemoryStorage } from "../../src/core/storage";

const DAY = 86_400_000;
const T0 = Date.parse("2026-10-01T10:00:00.000Z");
const at = (days: number) => new Date(T0 + days * DAY);
const retention = { core: 0.9, detail: 0.85 };

function answer(days: number, ratings: Record<string, Rating>, device = "desktop-aaaaaa"): DeviceLogEvent {
  return { t: at(days).toISOString(), ev: "answer", session: "s", task: "t", ratings, score: 1, ms: 1000, extended: false, device };
}

describe("replayLog", () => {
  it("one Good review ≈ 25 % mastery right after it", () => {
    const snap = replayLog([answer(0, { a: 3 })]);
    const m = fsrsMastery(snap, { now: at(0), retention }).get("a")!;
    expect(m.mastery).toBeGreaterThan(0.2);
    expect(m.mastery).toBeLessThan(0.3);
    expect(m.due).toBe(false);
  });

  it("never reviewed → null (0 %, not due)", () => {
    const snap = replayLog([answer(0, { a: 3 })]);
    expect(fsrsMastery(snap, { now: at(0), retention }).get("zzz")).toBeNull();
    expect(masteryAt(createEmptyCard(at(0)), at(0))).toBe(0);
  });

  it("spaced successes rise toward ~70 %, a failure drops hard", () => {
    const good: DeviceLogEvent[] = [];
    let d = 0;
    for (const gap of [0, 3, 8, 20, 40]) good.push(answer((d += gap), { a: 3 }));
    const s1 = replayLog(good);
    const m1 = fsrsMastery(s1, { now: at(d), retention }).get("a")!.mastery;
    expect(m1).toBeGreaterThan(0.6);
    const s2 = replayLog([...good, answer(d + 1, { a: 1 })]);
    const m2 = fsrsMastery(s2, { now: at(d + 1), retention }).get("a")!.mastery;
    expect(m2).toBeLessThan(m1 * 0.6);
  });

  it("decays over time and becomes due once R ≤ desired retention (per tier)", () => {
    const snap = replayLog([answer(0, { core: 3, detail: 3 })]);
    const S = snap.states.get("core")!.card.stability;
    const tierOf = (id: string) => (id === "core" ? "core" : "detail") as "core" | "detail";
    const src = (days: number) => fsrsMastery(snap, { now: at(days), retention, tierOf });
    expect(src(1).get("core")!.mastery).toBeLessThan(src(0).get("core")!.mastery);
    expect(src(10).get("core")!.mastery).toBeLessThan(src(1).get("core")!.mastery);
    // FSRS: R(S) = 0.9 → core due from day S, detail (0.85) later.
    expect(retrievabilityAt(snap.states.get("core")!.card, at(S))).toBeCloseTo(0.9, 3);
    expect(src(S * 0.9).get("core")!.due).toBe(false);
    expect(src(S * 1.01).get("core")!.due).toBe(true);
    expect(src(S * 1.01).get("detail")!.due).toBe(false);
    expect(src(S * 3).get("detail")!.due).toBe(true);
  });

  it("replays all devices in time order, not device order", async () => {
    const storage = new MemoryStorage();
    const clock = fixedClock(at(0));
    const a = new LogWriter(storage, "desktop-aaaaaa", clock);
    const b = new LogWriter(storage, "android-bbbbbb", clock);
    // desktop: day 0 Good, day 10 Good; android: day 5 Again (written last, but in between).
    await a.append({ ev: "answer", session: "s", task: "t", ratings: { x: 3 }, score: 1, ms: 1, extended: false, t: at(0).toISOString() });
    await a.append({ ev: "answer", session: "s", task: "t", ratings: { x: 3 }, score: 1, ms: 1, extended: false, t: at(10).toISOString() });
    await b.append({ ev: "answer", session: "s", task: "t", ratings: { x: 1 }, score: 0, ms: 1, extended: false, t: at(5).toISOString() });
    const merged = replayLog((await readMergedLog(storage)).events);
    const manual = replayLog([answer(0, { x: 3 }), answer(5, { x: 1 }), answer(10, { x: 3 })]);
    const wrong = replayLog([answer(0, { x: 3 }), answer(10, { x: 3 }), answer(10, { x: 1 })]);
    expect(merged.states.get("x")!.card.stability).toBeCloseTo(manual.states.get("x")!.card.stability, 9);
    expect(merged.states.get("x")!.card.stability).not.toBeCloseTo(wrong.states.get("x")!.card.stability, 3);
    expect(merged.states.get("x")!.reviews).toBe(3);
    expect(merged.states.get("x")!.lastRating).toBe(3);
  });

  it("skip, timeout and exam_result events rate their stats; other events are ignored", () => {
    const events: LogEvent[] = [
      { t: at(0).toISOString(), ev: "skip", session: "s", task: "t", statIds: ["a"], ms: 1 },
      { t: at(0).toISOString(), ev: "timeout", session: "s", task: "t", statIds: ["b"], ms: 1 },
      { t: at(0).toISOString(), ev: "timeout", session: "s", task: "t", ms: 1 },
      { t: at(1).toISOString(), ev: "exam_result", event: "Events/x.md", grade: 12, stats: { c: 0.95, d: 0.3 } },
      { t: at(1).toISOString(), ev: "session_end", session: "s", completed: true, ms: 1 },
    ];
    const snap = replayLog(events);
    expect(snap.states.get("a")!.lastRating).toBe(1);
    expect(snap.states.get("b")!.lastRating).toBe(1);
    expect(snap.states.get("c")!.lastRating).toBe(3);
    expect(snap.states.get("d")!.lastRating).toBe(1);
    expect(snap.states.size).toBe(4);
    expect(snap.count).toBe(5);
  });
});

describe("SR seeds", () => {
  const seed = srToFsrs({ due: "2026-10-20", interval: 30, ease: 250 });
  const seeds = statSeeds({ "n.md#1": ["s1", "s2"], "n.md#2": ["s2"], "n.md#3": ["s3"] }, new Map([
    ["n.md#1", seed],
    ["n.md#2", srToFsrs({ due: "2026-10-20", interval: 5, ease: 250 })],
    ["n.md#3", null],
  ]));

  it("weakest linked card wins; new cards give no seed", () => {
    expect(seeds.get("s1")!.stability).toBe(30);
    expect(seeds.get("s2")!.stability).toBe(5);
    expect(seeds.has("s3")).toBe(false);
  });

  it("a seed alone gives mastery; it is applied before the first logged review", () => {
    const now = new Date("2026-10-21T12:00:00");
    const snap = replayLog([], { seeds });
    const m = fsrsMastery(snap, { now, retention }).get("s1")!;
    expect(m.mastery).toBeGreaterThan(0.5);
    expect(snap.states.get("s1")!.seeded).toBe(true);
    const reviewed = replayLog([{ ...answer(0, { s1: 3 }), t: now.toISOString() }], { seeds });
    const fromEmpty = replayLog([{ ...answer(0, { s1: 3 }), t: now.toISOString() }]);
    expect(reviewed.states.get("s1")!.card.stability).toBeGreaterThan(30);
    expect(reviewed.states.get("s1")!.card.stability).toBeGreaterThan(fromEmpty.states.get("s1")!.card.stability * 5);
    expect(reviewed.states.get("s1")!.reviews).toBe(1);
  });

  it("a log line older than the seed's last review is clamped, not replayed into the past", () => {
    const snap = replayLog([answer(-400, { s1: 3 })], { seeds });
    const c = snap.states.get("s1")!.card;
    expect(c.last_review!.getTime()).toBe(seed.last_review!.getTime());
    expect(c.state).toBe(State.Review);
  });
});

describe("numbers", () => {
  it("exam readiness = mean R on the exam day (never practised counts 0)", () => {
    const snap = replayLog([answer(0, { a: 3, b: 3 })]);
    const exam = at(7);
    const r = retrievabilityAt(snap.states.get("a")!.card, exam);
    expect(examReadiness(snap, ["a", "b"], exam)).toBeCloseTo(r, 9);
    expect(examReadiness(snap, ["a", "b", "new1", "new2"], exam)).toBeCloseTo(r / 2, 9);
    expect(examReadiness(snap, [], exam)).toBe(0);
    expect(examReadiness(snap, ["a"], at(30))).toBeLessThan(examReadiness(snap, ["a"], exam));
  });

  it("group mastery counts core double", () => {
    expect(groupMastery([{ mastery: 0.8, tier: "core" }, { mastery: 0.2, tier: "detail" }])).toBeCloseTo(0.6, 9);
  });
});

describe("incremental replay", () => {
  const events = (n: number): DeviceLogEvent[] =>
    Array.from({ length: n }, (_, i) => answer(i * 0.37, { [`s${i % 50}`]: ((i * 7) % 4) + 1 as Rating }, i % 3 ? "desktop-aaaaaa" : "android-bbbbbb"));

  it("resuming from a checkpoint equals a full replay", () => {
    const all = events(500);
    const first = replayLog(all.slice(0, 300));
    const resumed = replayLog(all, { from: first });
    const full = replayLog(all);
    expect(resumed.resumed).toBe(true);
    expect(resumed.hash).toBe(full.hash);
    for (const [id, m] of full.states) expect(resumed.states.get(id)!.card).toEqual(m.card);
    // the checkpoint itself is untouched
    expect(first.count).toBe(300);
    expect(replayLog(all.slice(0, 300)).states.get("s1")!.card).toEqual(first.states.get("s1")!.card);
  });

  it("falls back to a full replay when older events appear or seeds change", () => {
    const all = events(100);
    const first = replayLog(all.slice(50));
    expect(replayLog(all, { from: first }).resumed).toBe(false);
    const seeded = replayLog(all.slice(0, 50), { seeds: new Map([["s1", srToFsrs({ due: "2026-09-01", interval: 3, ease: 250 })]]) });
    const again = replayLog(all, { from: seeded });
    expect(again.resumed).toBe(false);
    expect(again.states.get("s1")!.card).toEqual(replayLog(all).states.get("s1")!.card);
  });

  it("snapshots survive a JSON round trip", () => {
    const all = events(200);
    const snap = replayLog(all.slice(0, 120));
    const back = snapshotFromJson(JSON.parse(JSON.stringify(snapshotToJson(snap))));
    const resumed = replayLog(all, { from: back });
    expect(resumed.resumed).toBe(true);
    const full = replayLog(all);
    for (const [id, m] of full.states) expect(resumed.states.get(id)!.card).toEqual(m.card);
  });

  it("replays 20k events well under a second", () => {
    const all = Array.from({ length: 20_000 }, (_, i) => answer(i * 0.02, { [`s${i % 2000}`]: ((i * 7) % 4) + 1 as Rating, [`s${(i + 1) % 2000}`]: 3 }));
    const t = performance.now();
    const snap = replayLog(all);
    const ms = performance.now() - t;
    expect(snap.states.size).toBe(2000);
    expect(ms).toBeLessThan(500);
    const t2 = performance.now();
    replayLog([...all, answer(500, { s1: 3 })], { from: snap });
    expect(performance.now() - t2).toBeLessThan(100);
  });
});
