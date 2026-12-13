import { type Clock, isoTimestamp, systemClock } from "../clock";
import { isValidDeviceId } from "../device";
import { type DeviceLogEvent, LOG_EVENT_TYPES, type LogEvent, type LogEventInput } from "../model/log";
import { type StorageAdapter, joinPath } from "./adapter";
import { type JsonlSpec, jsonlLine, parseJsonl } from "./json";

/** Per-device append-only logs: log/<deviceId>/<YYYY-MM>.jsonl (month of the UTC timestamp). */
export const LOG_DIR = "log";
export const LOG_SCHEMA_VERSION = 1;

const EVENT_TYPES = new Set<string>(LOG_EVENT_TYPES);

export const LOG_SPEC: JsonlSpec<LogEvent> = {
  version: LOG_SCHEMA_VERSION,
  normalize: (line) =>
    typeof line.ev === "string" && EVENT_TYPES.has(line.ev) && typeof line.t === "string" && !Number.isNaN(Date.parse(line.t))
      ? (line as unknown as LogEvent)
      : null,
};

export function logPath(deviceId: string, t: string): string {
  return joinPath(LOG_DIR, deviceId, `${t.slice(0, 7)}.jsonl`);
}

export class LogWriter {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: StorageAdapter,
    readonly deviceId: string,
    private readonly clock: Clock = systemClock,
  ) {
    if (!isValidDeviceId(deviceId)) throw new Error(`Invalid device id: ${deviceId}`);
  }

  /** Stamps `t` (unless given) and appends one line. Appends are serialized so lines never interleave. */
  append<E extends LogEventInput>(input: E): Promise<LogEvent> {
    const { t, ...rest } = input;
    const event = { t: t ?? isoTimestamp(this.clock.now()), ...rest } as unknown as LogEvent;
    const run = this.queue.then(() => this.storage.appendText(logPath(this.deviceId, event.t), jsonlLine(event)));
    this.queue = run.catch(() => undefined);
    return run.then(() => event);
  }
}

export interface ReadLogOptions {
  /** Only months ≥ this ("YYYY-MM"). */
  fromMonth?: string;
  /** Only months ≤ this ("YYYY-MM"). */
  toMonth?: string;
}

export interface MergedLog {
  events: DeviceLogEvent[];
  /** Unreadable lines (e.g. a half-synced last line), summed over all files. */
  bad: number;
  /** Lines from a newer plugin version (skipped). */
  newer: number;
  devices: string[];
}

/** Reads all devices' logs and merges them sorted by time (ties: device id, then line order). */
export async function readMergedLog(storage: StorageAdapter, opts: ReadLogOptions = {}): Promise<MergedLog> {
  const result: MergedLog = { events: [], bad: 0, newer: 0, devices: [] };
  const { folders } = await storage.list(LOG_DIR);
  const keyed: { e: DeviceLogEvent; ms: number; i: number }[] = [];
  for (const folder of folders) {
    const device = folder.split("/").pop()!;
    result.devices.push(device);
    const { files } = await storage.list(folder);
    for (const file of files) {
      const m = /\/(\d{4}-\d{2})\.jsonl$/.exec(file);
      if (!m) continue;
      const month = m[1]!;
      if (opts.fromMonth && month < opts.fromMonth) continue;
      if (opts.toMonth && month > opts.toMonth) continue;
      const parsed = parseJsonl(await storage.readText(file), LOG_SPEC);
      result.bad += parsed.bad;
      result.newer += parsed.newer;
      for (const e of parsed.items) keyed.push({ e: { ...e, device }, ms: Date.parse(e.t), i: keyed.length });
    }
  }
  keyed.sort((a, b) => a.ms - b.ms || (a.e.device < b.e.device ? -1 : a.e.device > b.e.device ? 1 : 0) || a.i - b.i);
  result.events = keyed.map((k) => k.e);
  result.devices.sort();
  return result;
}
