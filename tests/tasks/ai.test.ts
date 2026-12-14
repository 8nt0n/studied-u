import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixedClock } from "../../src/core/clock";
import { JobQueue } from "../../src/core/jobs/queue";
import type { AtomicStat } from "../../src/core/model/stat";
import { GENERATE_SYSTEM } from "../../src/core/prompts/generate-tasks";
import { MemoryStorage } from "../../src/core/storage/memory";
import type { PodcastStudio } from "../../src/core/podcast/build";
import type { PodcastResponse } from "../../src/core/prompts/podcast-script";
import { buildGeneratePrompt, gradeShort, mapGenerated, mapPodcastScript, runExplain, runGenerateTasks, GENERATE_BATCH } from "../../src/core/tasks/ai";
import { TaskBank } from "../../src/core/tasks/bank";
import { PODCAST_JOB, TaskService } from "../../src/core/tasks/service";
import { fakeRouter } from "../stats/helpers";
import { setLang } from "../../src/core/i18n";

// The recordings were made with the German prompts, which systemIn() leaves unchanged.
beforeAll(() => setLang("de"));
afterAll(() => setLang("en"));

const stat = (id: string, text: string, extra: Partial<AtomicStat> = {}): AtomicStat => ({
  id,
  anchor: `su-${id}`,
  file: "Fächer/Info/RAID.md",
  text,
  kind: "begriff",
  tier: "core",
  sourceHash: "h",
  status: "active",
  created: "2026-10-01",
  subject: "info",
  ...extra,
});
const SRC = { file: "Fächer/Info/RAID.md", headingPath: ["RAID", "RAID 1"], text: "RAID 1 spiegelt die Daten auf zwei Platten (Mirroring)." };
const S1 = stat("aaaaaa", "Kann RAID 1 erklären");
const S2 = stat("bbbbbb", "Weiß, dass RAID 1 die Kapazität halbiert");

const GOOD = {
  tasks: [
    { type: "mc", level: 0, stats: ["s1"], seconds: 20, question: "Was macht RAID 1?", options: ["Spiegeln", "Verteilen", "Parität"], correct: [0], explanation: "RAID 1 = Mirroring." },
    { type: "cloze", level: 1, stats: ["s1", "s2"], seconds: 30, text: "RAID 1 {{0}} die Daten.", gaps: [{ answer: "spiegelt", variants: ["spiegelt", "kopiert"] }] },
    { type: "short", level: 2, stats: ["s2"], seconds: 90, question: "Warum halbiert RAID 1 die Kapazität?", rubric: ["Jede Platte hat alle Daten", "Nutzbar = eine Platte"], modelAnswer: "Weil alles doppelt liegt." },
    // Rejected: two correct options in a single-answer mc, unknown stat, cloze marker missing.
    { type: "mc", level: 0, stats: ["s1"], seconds: 20, question: "?", options: ["a", "b"], correct: [0, 1] },
    { type: "order", level: 1, stats: ["s9"], seconds: 20, question: "Ordne", steps: ["a", "b", "c"] },
    { type: "cloze", level: 1, stats: ["s1"], seconds: 20, text: "Kein Marker", gaps: [{ answer: "x" }] },
  ],
};

describe("generate_tasks", () => {
  it("builds a prompt with shared blocks, temp ids and levels", () => {
    const { prompt, ids } = buildGeneratePrompt({ subject: "Informatik", stats: [{ stat: S1, source: SRC, levels: [1, 0] }, { stat: S2, source: SRC }], existing: ["mc: Was ist RAID?"] });
    expect(ids).toEqual(new Map([["s1", "aaaaaa"], ["s2", "bbbbbb"]]));
    expect(prompt.match(/\[b1\]/g)).toHaveLength(1);
    expect(prompt).toContain("[s1] Kann RAID 1 erklären (kind: begriff, tier: core, block: b1, levels: 0, 1)");
    expect(prompt).toContain("levels: 0, 1, 2)");
    expect(prompt).toContain("- mc: Was ist RAID?");
    expect(prompt).not.toContain("aaaaaa");
  });

  it("maps, validates and gives stable ids", () => {
    const ids = new Map([["s1", "aaaaaa"], ["s2", "bbbbbb"]]);
    const a = mapGenerated(GOOD as never, ids, "2026-10-25T00:00:00.000Z");
    expect(a.tasks.map((t) => t.type)).toEqual(["mc", "cloze", "short"]);
    expect(a.tasks[1]!.statIds).toEqual(["aaaaaa", "bbbbbb"]);
    expect(a.tasks[1]!.payload).toEqual({ text: "RAID 1 {{0}} die Daten.", gaps: [{ answer: "spiegelt", variants: ["kopiert"] }] });
    expect(a.rejected.map((r) => r.index)).toEqual([3, 4, 5]);
    expect(a.rejected[0]!.problems.join()).toMatch(/every option/);
    expect(mapGenerated(GOOD as never, ids).tasks.map((t) => t.id)).toEqual(a.tasks.map((t) => t.id));
  });

  it("runs in batches through the router and puts the fixed prompt first", async () => {
    const stats = Array.from({ length: GENERATE_BATCH + 1 }, (_, i) => ({ stat: stat(`s${i}xxxx`, `Kann ${i}`), source: SRC }));
    const { router, calls } = fakeRouter({ generate_tasks: [{ tasks: [] }, GOOD] });
    const r = await runGenerateTasks(router, { subject: "Info", stats });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.system).toBe(GENERATE_SYSTEM);
    // The second batch has only s1: the cloze keeps s1 (unknown temp ids are dropped), the s2-only short is rejected.
    expect(r.tasks.map((t) => t.type)).toEqual(["mc", "cloze"]);
    // beta.7 A3: the first batch got no task, so its stats are reported as skipped.
    expect(r.skipped).toEqual(stats.slice(0, GENERATE_BATCH).map((s) => s.stat.id));
    await expect(runGenerateTasks(fakeRouter({ generate_tasks: [{ fail: "http" }] }).router, { subject: "Info", stats })).rejects.toThrow(/generate_tasks failed/);
  });
});

describe("grade_short", () => {
  const p = { question: "Warum?", rubric: ["Punkt A", "Punkt B"], modelAnswer: "A und B." };
  it("scores from the rubric verdicts", async () => {
    const { router, calls } = fakeRouter({ grade_answer: [{ points: [{ id: "k1", verdict: "met" }, { id: "k2", verdict: "partly" }], feedback: " Gut, B fehlt teilweise. " }] });
    const g = await gradeShort(router, p, "Weil A, und irgendwie B");
    expect(g).toMatchObject({ ok: true, score: 0.75, feedback: "Gut, B fehlt teilweise." });
    expect(calls[0]!.prompt).toContain("<<<\nWeil A, und irgendwie B\n>>>");
    const skipped = await gradeShort(fakeRouter({ grade_answer: [{ points: [{ id: "k1", verdict: "met" }], feedback: "x" }] }).router, p, "A");
    expect(skipped.ok && skipped.score).toBe(0.5);
  });
  it("falls back to the model answer + self-rating, never throws", async () => {
    expect(await gradeShort(fakeRouter({ grade_answer: [{ fail: "http", skipped: true }] }).router, p, "A")).toMatchObject({ ok: false, selfRating: true, modelAnswer: "A und B." });
    expect(await gradeShort(fakeRouter({ grade_answer: [() => { throw new Error("offline"); }] }).router, p, "A")).toMatchObject({ ok: false, reason: expect.stringContaining("offline") });
    expect(await gradeShort(fakeRouter({}).router, p, "  ")).toMatchObject({ ok: true, score: 0 });
  });
});

describe("explain + TaskService jobs", () => {
  it("stores a mini lesson as an explain task", async () => {
    const { router } = fakeRouter({ explain: [{ title: "RAID 1", markdown: "**Spiegeln.** RAID 1 schreibt alles doppelt. Merke: zwei Platten, eine Kapazität." }] });
    const { task } = await runExplain(router, S1, SRC, { subject: "Info" });
    expect(task).toMatchObject({ type: "explain", statIds: ["aaaaaa"], level: 0, source: "ai" });
  });

  it("queues generation from a selection miss, runs it and fills the bank", async () => {
    const storage = new MemoryStorage();
    const clock = fixedClock("2026-10-25T10:00:00Z");
    const bank = new TaskBank(storage, "lap", clock);
    const { router, calls } = fakeRouter({ generate_tasks: [GOOD], explain: [{ title: "RAID 1", markdown: "x".repeat(50) }] });
    const stats = new Map([S1, S2].map((s) => [s.id, s]));
    let queue!: JobQueue;
    const svc = new TaskService({ bank, router, queue: () => queue, stat: (id) => stats.get(id), statsOfFile: () => [S1, S2], source: () => SRC, clock });
    const done: Promise<void>[] = [];
    queue = new JobQueue({ storage, deviceId: "lap", clock, handlers: svc.handlers(), schedule: (fn) => (done.push(Promise.resolve().then(fn)), () => {}) });
    const sel = await svc.select(["info"], [{ id: "aaaaaa", mastery: 0 }, { id: "bbbbbb", mastery: 0.9 }], [], { queueMissing: false });
    expect(sel.generate).toEqual([{ statId: "aaaaaa", level: 0 }, { statId: "bbbbbb", level: 2 }]);
    const [job] = await svc.queueGenerate(sel.generate);
    expect(job!.payload).toEqual({ subject: "info", stats: [{ id: "aaaaaa", levels: [0] }, { id: "bbbbbb", levels: [2] }] });
    for (let i = 0; i < 50 && queue.snapshot().done < 1; i++) await new Promise((r) => setTimeout(r, 1));
    expect(queue.snapshot().done).toBe(1);
    expect(calls[0]!.prompt).toContain("levels: 0)");
    const loaded = await bank.load("info");
    expect(loaded.tasks).toHaveLength(3);
    const again = await svc.select(["info"], [{ id: "aaaaaa", mastery: 0 }], []);
    expect(again.picks[0]!.task.type).toBe("mc");
    await svc.queueExplain("aaaaaa");
    for (let i = 0; i < 50 && queue.snapshot().done < 2; i++) await new Promise((r) => setTimeout(r, 1));
    expect((await bank.load("info")).tasks.some((t) => t.type === "explain")).toBe(true);
    expect(await svc.queueGenerateForNote("Fächer/Info/RAID.md")).toHaveLength(1);
  });
});

describe("podcasts", () => {
  const SCRIPT: PodcastResponse = {
    title: "RAID 1",
    turns: [
      { speaker: "Lina", text: "Was **macht** RAID 1?" },
      { speaker: "Tom", text: "Es spiegelt  die Daten." },
    ],
    points: [
      { text: "Spiegelung", turn: 1 },
      { text: "Zwei Platten", turn: 9 },
    ],
  };
  const pcm = btoa(String.fromCharCode(...new Uint8Array(Int16Array.from({ length: 4800 }, (_, i) => Math.round(Math.sin(i / 8) * 9000)).buffer)));

  function setup(speak: PodcastStudio["speak"]) {
    const bank = new TaskBank(new MemoryStorage(), "lap", fixedClock("2026-10-25T10:00:00Z"));
    const { router, calls } = fakeRouter({ podcast_script: [SCRIPT, SCRIPT] });
    const saved: string[] = [];
    const studio: PodcastStudio = { available: () => true, speak, saveAudio: async (path) => void saved.push(path) };
    const svc = new TaskService({ bank, router, queue: () => ({ enqueue: async () => { throw new Error("not used"); } }), stat: () => S1, source: () => SRC, studio });
    const run = () => svc.handlers()[PODCAST_JOB]!({ payload: { statId: S1.id } } as never);
    return { bank, calls, saved, run };
  }
  const spoken = { ok: true as const, value: { data: pcm, mimeType: "audio/L16;rate=24000" }, usage: { provider: "gemini" as const, model: "m", inTokens: 1, outTokens: 1 } };

  it("cleans up what would be read out loud and keeps every point on a real turn", () => {
    const m = mapPodcastScript(SCRIPT);
    expect(m.turns).toEqual([
      { speaker: 0, text: "Was macht RAID 1?" },
      { speaker: 1, text: "Es spiegelt die Daten." },
    ]);
    expect(m.points.map((p) => p.turn)).toEqual([1, 1]);
  });

  it("makes the task only when the audio is saved, and a second job for the stat costs nothing", async () => {
    const { bank, calls, saved, run } = setup(async () => spoken);
    await run();
    const tasks = (await bank.load("info")).tasks;
    expect(tasks.map((t) => t.type)).toEqual(["podcast"]);
    expect(saved).toHaveLength(1);
    await run();
    expect(calls).toHaveLength(1);
    expect(saved).toHaveLength(1);
  });

  it("repeats only the speech when that failed", async () => {
    let tries = 0;
    const { bank, calls, run } = setup(async () => (++tries === 1 ? { ok: false, reason: "http", detail: "429" } : spoken));
    await expect(run()).rejects.toMatchObject({ retryable: true });
    expect((await bank.load("info")).tasks).toEqual([]);
    await run();
    expect(calls).toHaveLength(1);
    expect((await bank.load("info")).tasks).toHaveLength(1);
  });
});
