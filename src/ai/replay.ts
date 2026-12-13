/**
 * Record/replay at the transport level (tests, offline dev). The key is a hash of method + URL + request body;
 * headers (API keys!) are never hashed or stored. A file-backed store for Node lives in scripts/lib/replay-files.mjs.
 */
import { hashText } from "../core/scan/hash";
import type { HttpRequest, HttpResponse, Transport } from "../core/ai/transport";

export interface Recording {
  request: { method: string; url: string; body: unknown };
  response: HttpResponse;
}

export interface ReplayStore {
  get(hash: string): Promise<Recording | null> | Recording | null;
  put(hash: string, rec: Recording): Promise<void> | void;
}

export class MemoryReplayStore implements ReplayStore {
  readonly map = new Map<string, Recording>();
  get(hash: string): Recording | null {
    return this.map.get(hash) ?? null;
  }
  put(hash: string, rec: Recording): void {
    this.map.set(hash, rec);
  }
}

/** JSON.stringify with sorted object keys. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

function parseBody(body: string | undefined): unknown {
  if (body === undefined) return null;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

export function requestHash(req: HttpRequest): string {
  return hashText(stableStringify({ method: req.method, url: req.url, body: parseBody(req.body) }));
}

export type ReplayMode = "replay" | "record" | "auto";

/**
 * - replay: only recordings; a miss returns status 599 (never calls out).
 * - record: always calls `inner` and stores the response.
 * - auto: recording if there is one, else call + store.
 * Only 200 responses are stored unless `recordErrors`.
 */
export function replayTransport(store: ReplayStore, opts: { mode: ReplayMode; inner?: Transport; recordErrors?: boolean; hash?: (req: HttpRequest) => string }): Transport {
  return async (req) => {
    const hash = (opts.hash ?? requestHash)(req);
    if (opts.mode !== "record") {
      const rec = await store.get(hash);
      if (rec) return rec.response;
      if (opts.mode === "replay" || !opts.inner) return { status: 599, text: `no recording for request ${hash}` };
    }
    if (!opts.inner) return { status: 599, text: "no inner transport" };
    const res = await opts.inner(req);
    if (res.status === 200 || opts.recordErrors)
      await store.put(hash, { request: { method: req.method, url: req.url, body: parseBody(req.body) }, response: res });
    return res;
  };
}
