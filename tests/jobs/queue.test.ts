import { describe, expect, it } from "vitest";
import { fixedClock } from "../../src/core/clock";
import { nextDeepSeekOffPeak } from "../../src/core/ai/pricing";
import { FAILED_KEEP_MS, JobQueue, type JobRecord, type QueueSnapshot } from "../../src/core/jobs/queue";
import { MemoryStorage } from "../../src/core/storage/memory";

function setup(handlers: Record<string, (j: JobRecord) => Promise<void>>, extra: Partial<ConstructorParameters<typeof JobQueue>[0]> = {}) {
  const storage = new MemoryStorage();
  const clock = fixedClock("2026-10-25T12:00:00Z");
  const timers: { fn: () => void; ms: number }[] = [];
  const q = new JobQueue({ storage, deviceId: "dev1", handlers, clock, schedule: (fn, ms) => (timers.push({ fn, ms }), () => undefined), ...extra });
  return { q, storage, clock, timers };
}

describe("JobQueue", () => {
  it("runs one job at a time in order, dedupes by key, persists, and reports progress", async () => {
    const order: string[] = [];
    let active = 0;
    let maxActive = 0;
    const { q, storage } = setup({
      work: async (j) => {
        active++;
        maxActive = Math.max(maxActive, active);
        await Promise.resolve();
        order.push(String(j.payload.n));
        active--;
      },
    });
    const snaps: QueueSnapshot[] = [];
    q.subscribe((s) => snaps.push(s));
    await q.enqueue({ kind: "work", key: "a", label: "A", payload: { n: 1 } });
    await q.enqueue({ kind: "work", key: "b", label: "B", payload: { n: 2 } });
    await q.enqueue({ kind: "work", key: "b", label: "B", payload: { n: 3 } });
    await q.idle();
    expect(maxActive).toBe(1);
    expect(order).toEqual(["1", "3"]);
    expect(q.snapshot()).toMatchObject({ queued: 0, done: 2, running: null });
    expect(snaps.some((s) => s.running?.key === "a")).toBe(true);
    expect(JSON.parse(storage.files.get("jobs/dev1.json")!).data.jobs).toHaveLength(2);
  });
  it("survives a restart: a job that was running runs again", async () => {
    const { q, storage, clock } = setup({ work: () => new Promise(() => undefined) });
    await q.enqueue({ kind: "work", key: "a", label: "A" });
    await Promise.resolve();
    q.stop();
    let ran = 0;
    const q2 = new JobQueue({ storage, deviceId: "dev1", clock, handlers: { work: async () => void ran++ } });
    await q2.load();
    q2.kick();
    await q2.idle();
    expect(ran).toBe(1);
  });
  it("retries retryable errors with backoff, then fails; non-retryable fail at once; retry() requeues", async () => {
    let calls = 0;
    const { q, clock, timers } = setup(
      {
        flaky: async () => {
          calls++;
          throw new Error("503");
        },
        bad: async () => {
          throw Object.assign(new Error("no key"), { retryable: false });
        },
      },
      { maxAttempts: 2, retryDelayMs: 1000 },
    );
    await q.enqueue({ kind: "flaky", key: "f", label: "F" });
    await q.idle();
    expect(q.snapshot()).toMatchObject({ queued: 1, waitingUntil: "2026-10-25T12:00:01.000Z" });
    expect(timers.at(-1)!.ms).toBe(1000);
    clock.advance(1000);
    timers.at(-1)!.fn();
    await q.idle();
    expect(calls).toBe(2);
    expect(q.snapshot()).toMatchObject({ queued: 0, failed: 1 });
    await q.enqueue({ kind: "bad", key: "b", label: "B" });
    await q.idle();
    const bad = q.snapshot().jobs.find((j) => j.key === "b")!;
    expect(bad).toMatchObject({ status: "failed", attempts: 1, error: "no key" });
    await q.retry(q.snapshot().jobs.find((j) => j.key === "f")!.id);
    await q.idle();
    expect(calls).toBe(3);
  });
  it("defers bulk jobs to off-peak; a non-bulk request for the same key runs now", async () => {
    // Monday 07:30 UTC is DeepSeek peak (06–10).
    let ran = 0;
    const { q, clock, timers } = setup({ x: async () => void ran++ }, { deferUntil: (j, now) => (j.bulk ? nextDeepSeekOffPeak(now) : null) });
    clock.set("2026-10-26T07:30:00Z");
    expect(nextDeepSeekOffPeak(clock.now()).toISOString()).toBe("2026-10-26T10:00:00.000Z");
    await q.enqueue({ kind: "x", key: "k", label: "K", bulk: true });
    await q.idle();
    expect(ran).toBe(0);
    expect(q.snapshot().waitingUntil).toBe("2026-10-26T10:00:00.000Z");
    expect(timers.at(-1)!.ms).toBe(30 * 60_000);
    await q.enqueue({ kind: "x", key: "k", label: "K", bulk: false });
    await q.idle();
    expect(ran).toBe(1);
  });
  it("canRun = false keeps everything queued (not the main device)", async () => {
    let ran = 0;
    const { q } = setup({ x: async () => void ran++ }, { canRun: () => false });
    await q.enqueue({ kind: "x", key: "k", label: "K" });
    await q.idle();
    expect(ran).toBe(0);
    expect(q.snapshot().queued).toBe(1);
  });
});

describe("JobQueue: enqueue while pump() scans (Phase 1 leftover)", () => {
  it("runs a job enqueued while the scan awaits deferUntil, without waiting for a timer", async () => {
    const ran: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let first = true;
    const { q } = setup(
      { work: async (j) => void ran.push(j.key) },
      {
        deferUntil: async (j) => {
          if (j.bulk && first) {
            first = false;
            await gate;
          }
          return j.bulk ? new Date("2026-10-26T00:00:00Z") : null;
        },
      },
    );
    await q.enqueue({ kind: "work", key: "bulk", label: "bulk", bulk: true });
    await q.enqueue({ kind: "work", key: "now", label: "now" });
    release();
    await q.idle();
    expect(ran).toEqual(["now"]);
  });
});

describe("JobQueue beta.7", () => {
  it("A1 delayMs: the job waits; each delayed enqueue pushes it out; an enqueue without delay runs it now", async () => {
    const ran: string[] = [];
    const { q, clock } = setup({ work: async (j) => void ran.push(j.key) });
    await q.enqueue({ kind: "work", key: "a", label: "A", delayMs: 60_000 });
    await q.idle();
    expect(ran).toEqual([]);
    expect(q.find("a")).toMatchObject({ status: "queued", notBefore: "2026-10-25T12:01:00.000Z" });
    clock.advance(30_000);
    await q.enqueue({ kind: "work", key: "a", label: "A", delayMs: 60_000 });
    await q.idle();
    expect(q.find("a")!.notBefore).toBe("2026-10-25T12:01:30.000Z");
    await q.enqueue({ kind: "work", key: "a", label: "A" });
    await q.idle();
    expect(ran).toEqual(["a"]);
  });
  it("A5: a failed job is pruned 14 days after it failed (on load)", async () => {
    const { q, storage, clock } = setup({
      bad: async () => {
        throw Object.assign(new Error("no key"), { retryable: false });
      },
    });
    await q.enqueue({ kind: "bad", key: "b", label: "B" });
    await q.idle();
    expect(q.snapshot().failed).toBe(1);
    q.stop();
    const reload = async () => {
      const q2 = new JobQueue({ storage, deviceId: "dev1", clock, handlers: {} });
      await q2.load();
      return q2.snapshot().failed;
    };
    clock.advance(FAILED_KEEP_MS - 60_000);
    expect(await reload()).toBe(1);
    clock.advance(120_000);
    expect(await reload()).toBe(0);
  });
});
