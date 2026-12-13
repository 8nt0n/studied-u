// Persistent background job queue (plan §3.3, §9.2): concurrency 1, survives restarts (jobs/<device>.json), dedupes
// by key, retries transient failures with backoff (the router already falls back between providers), and lets bulk
// jobs wait for DeepSeek off-peak hours. Progress is observable with `subscribe`. Pure: storage, clock and the timer
// are injected.

import { type Clock, isoTimestamp, systemClock } from "../clock";
import { joinPath, type StorageAdapter } from "../storage/adapter";
import { type JsonSpec, readJson, writeJson } from "../storage/json";

export type JobStatus = "queued" | "running" | "done" | "failed";

export interface JobRecord<P = Record<string, unknown>> {
  id: string;
  kind: string;
  /** Dedupe key: enqueuing the same key again updates the queued job instead of adding one. */
  key: string;
  label: string;
  payload: P;
  /** Bulk jobs (full extraction, regroup) may be deferred to off-peak hours. */
  bulk: boolean;
  status: JobStatus;
  attempts: number;
  created: string;
  updated: string;
  /** Not before this time (retry backoff). */
  notBefore?: string;
  error?: string;
}

export interface QueueSnapshot {
  running: JobRecord | null;
  queued: number;
  failed: number;
  done: number;
  /** Queued jobs that wait (backoff or off-peak), with the earliest time one may start. */
  waitingUntil: string | null;
  jobs: readonly JobRecord[];
}

export type JobHandler = (job: JobRecord) => Promise<void>;

/** An error a handler throws to say whether a retry may help (default: retry). */
export interface RetryHint {
  retryable?: boolean;
}

export interface QueueOptions {
  storage: StorageAdapter;
  deviceId: string;
  handlers: Record<string, JobHandler>;
  clock?: Clock;
  /** Starts a timer; returns a cancel function. Default: setTimeout. */
  schedule?: (fn: () => void, ms: number) => () => void;
  /** Time a queued job must wait for (e.g. next DeepSeek off-peak for bulk jobs), or null to run now. */
  deferUntil?: (job: JobRecord, now: Date) => Date | null | Promise<Date | null>;
  /** false = nothing runs (e.g. not the main device). Checked before every job. */
  canRun?: () => boolean;
  maxAttempts?: number;
  /** First retry delay; doubles per attempt. Default 60 s. */
  retryDelayMs?: number;
  /** Finished jobs kept in the file for the UI. Default 30. */
  keepDone?: number;
  /** Failed jobs are dropped this long after their last attempt. Default FAILED_KEEP_MS (14 days). */
  keepFailedMs?: number;
}

export const JOBS_DIR = "jobs";
/** Failed jobs stay visible this long, then go: a month-old failure only alarms. */
export const FAILED_KEEP_MS = 14 * 24 * 3600_000;

interface QueueFile {
  jobs: JobRecord[];
  seq: number;
}

const QUEUE_SPEC: JsonSpec<QueueFile> = {
  version: 1,
  defaults: () => ({ jobs: [], seq: 0 }),
  normalize: (d) => {
    const f = (d && typeof d === "object" ? d : {}) as Partial<QueueFile>;
    return { jobs: Array.isArray(f.jobs) ? f.jobs : [], seq: typeof f.seq === "number" ? f.seq : 0 };
  },
};

export class JobQueue {
  private file: QueueFile = QUEUE_SPEC.defaults();
  private loaded = false;
  private running: JobRecord | null = null;
  private listeners = new Set<(s: QueueSnapshot) => void>();
  private cancelTimer: (() => void) | null = null;
  private pumping: Promise<void> | null = null;
  /** kick() came while pump() was looking: look again before going idle (a job enqueued mid-scan isn't missed). */
  private kickedWhilePumping = false;
  private stopped = false;
  private waitingUntil: string | null = null;
  private readonly clock: Clock;
  readonly path: string;

  constructor(private readonly o: QueueOptions) {
    this.clock = o.clock ?? systemClock;
    this.path = joinPath(JOBS_DIR, `${o.deviceId}.json`);
  }

  async load(): Promise<void> {
    this.file = await readJson(this.o.storage, this.path, QUEUE_SPEC);
    // A job that was running when the app closed runs again.
    for (const j of this.file.jobs) if (j.status === "running") j.status = "queued";
    this.prune();
    this.loaded = true;
    this.emit();
  }

  subscribe(fn: (s: QueueSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => this.listeners.delete(fn);
  }

  snapshot(): QueueSnapshot {
    const jobs = this.file.jobs;
    return {
      running: this.running,
      queued: jobs.filter((j) => j.status === "queued").length,
      failed: jobs.filter((j) => j.status === "failed").length,
      done: jobs.filter((j) => j.status === "done").length,
      waitingUntil: this.waitingUntil,
      jobs: jobs.map((j) => ({ ...j })),
    };
  }

  find(key: string): JobRecord | undefined {
    return this.file.jobs.find((j) => j.key === key && (j.status === "queued" || j.status === "running"));
  }

  /**
   * Adds a job (or refreshes the queued one with the same key) and starts the queue. `delayMs` debounces: the job
   * starts no earlier than `delayMs` after the last request for its key (extraction waits until a note is left alone).
   * A request without a delay lets a waiting job run now, unless it waits for a retry backoff.
   */
  async enqueue(job: { kind: string; key: string; label: string; payload?: Record<string, unknown>; bulk?: boolean; delayMs?: number }): Promise<JobRecord> {
    if (!this.loaded) await this.load();
    const now = isoTimestamp(this.clock.now());
    const notBefore = job.delayMs && job.delayMs > 0 ? isoTimestamp(new Date(this.clock.now().getTime() + job.delayMs)) : null;
    const queued = this.file.jobs.find((j) => j.key === job.key && j.status === "queued");
    let rec: JobRecord;
    if (queued) {
      queued.payload = job.payload ?? queued.payload;
      queued.label = job.label;
      // A non-bulk request for the same thing (user edited the note) is not deferred.
      queued.bulk = queued.bulk && (job.bulk ?? false);
      queued.updated = now;
      if (notBefore) {
        if (!queued.notBefore || queued.notBefore < notBefore) queued.notBefore = notBefore;
      } else if (queued.attempts === 0) delete queued.notBefore;
      rec = queued;
    } else {
      // Failed/done entries with the same key are replaced; a running one stays and the new one runs after it.
      this.file.jobs = this.file.jobs.filter((j) => !(j.key === job.key && (j.status === "failed" || j.status === "done")));
      rec = {
        id: `j${++this.file.seq}`,
        kind: job.kind,
        key: job.key,
        label: job.label,
        payload: job.payload ?? {},
        bulk: job.bulk ?? false,
        status: "queued",
        attempts: 0,
        created: now,
        updated: now,
        ...(notBefore ? { notBefore } : {}),
      };
      this.file.jobs.push(rec);
    }
    await this.persist();
    this.kick();
    return rec;
  }

  /** Puts a failed job back into the queue. */
  async retry(id: string): Promise<void> {
    const j = this.file.jobs.find((x) => x.id === id);
    if (!j || j.status !== "failed") return;
    j.status = "queued";
    j.attempts = 0;
    delete j.notBefore;
    delete j.error;
    await this.persist();
    this.kick();
  }

  /** Removes a queued or failed job. */
  async remove(id: string): Promise<void> {
    this.file.jobs = this.file.jobs.filter((j) => j.id !== id || j.status === "running");
    await this.persist();
  }

  /** Starts processing (also called by enqueue). */
  kick(): void {
    if (this.stopped) return;
    if (this.pumping) {
      this.kickedWhilePumping = true;
      return;
    }
    this.cancelTimer?.();
    this.cancelTimer = null;
    this.pumping = this.pump().finally(() => {
      this.pumping = null;
    });
  }

  /** Resolves when the queue has nothing runnable right now (tests, scripts). */
  async idle(): Promise<void> {
    while (this.pumping) await this.pumping;
  }

  stop(): void {
    this.stopped = true;
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  private async pump(): Promise<void> {
    if (!this.loaded) await this.load();
    for (;;) {
      this.kickedWhilePumping = false;
      if (this.stopped || (this.o.canRun && !this.o.canRun())) return;
      const now = this.clock.now();
      let next: JobRecord | null = null;
      let wake: number | null = null;
      for (const j of this.file.jobs) {
        if (j.status !== "queued") continue;
        let at = j.notBefore ? Date.parse(j.notBefore) : 0;
        const d = this.o.deferUntil ? await this.o.deferUntil(j, now) : null;
        if (d) at = Math.max(at, d.getTime());
        if (at <= now.getTime()) {
          next = j;
          break;
        }
        wake = wake === null ? at : Math.min(wake, at);
      }
      if (!next) {
        if (this.kickedWhilePumping) continue;
        this.waitingUntil = wake === null ? null : isoTimestamp(new Date(wake));
        this.emit();
        if (wake !== null) this.arm(wake - now.getTime());
        return;
      }
      this.waitingUntil = null;
      await this.runOne(next);
    }
  }

  private arm(ms: number): void {
    const schedule = this.o.schedule ?? ((fn, t) => {
      const h = window.setTimeout(fn, t);
      return () => window.clearTimeout(h);
    });
    this.cancelTimer?.();
    // Cap long waits so a changed clock / settings are picked up.
    this.cancelTimer = schedule(() => {
      this.cancelTimer = null;
      this.kick();
    }, Math.max(1000, Math.min(ms, 30 * 60_000)));
  }

  private async runOne(job: JobRecord): Promise<void> {
    const handler = this.o.handlers[job.kind];
    job.status = "running";
    job.attempts++;
    job.updated = isoTimestamp(this.clock.now());
    this.running = job;
    await this.persist();
    try {
      if (!handler) throw Object.assign(new Error(`no handler for job kind "${job.kind}"`), { retryable: false });
      await handler(job);
      job.status = "done";
      delete job.error;
      delete job.notBefore;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const retryable = (e as RetryHint | null)?.retryable !== false;
      job.error = msg;
      if (retryable && job.attempts < (this.o.maxAttempts ?? 3)) {
        job.status = "queued";
        job.notBefore = isoTimestamp(new Date(this.clock.now().getTime() + (this.o.retryDelayMs ?? 60_000) * 2 ** (job.attempts - 1)));
      } else job.status = "failed";
    }
    job.updated = isoTimestamp(this.clock.now());
    this.running = null;
    this.prune();
    await this.persist();
  }

  private prune(): void {
    const keep = this.o.keepDone ?? 30;
    const done = this.file.jobs.filter((j) => j.status === "done");
    const drop = new Set(done.slice(0, Math.max(0, done.length - keep)).map((j) => j.id));
    const cutoff = this.clock.now().getTime() - (this.o.keepFailedMs ?? FAILED_KEEP_MS);
    for (const j of this.file.jobs) if (j.status === "failed" && Date.parse(j.updated) < cutoff) drop.add(j.id);
    if (drop.size) this.file.jobs = this.file.jobs.filter((j) => !drop.has(j.id));
  }

  private async persist(): Promise<void> {
    this.emit();
    try {
      await writeJson(this.o.storage, this.path, this.file, QUEUE_SPEC);
    } catch (e) {
      console.error("[studied-u] could not save the job queue", e);
    }
  }

  private emit(): void {
    const s = this.snapshot();
    for (const l of this.listeners) {
      try {
        l(s);
      } catch {
        /* a broken listener must not stop the queue */
      }
    }
  }
}
