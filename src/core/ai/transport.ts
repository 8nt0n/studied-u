/** HTTP transport: requestUrl in Obsidian (src/obsidian/ai-transport.ts), fetch in Node/vitest. */

export interface HttpRequest {
  url: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  text: string;
}

export type Transport = (req: HttpRequest) => Promise<HttpResponse>;

/** Thrown (or used as the rejection) when a request runs past its timeout. */
export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`timeout after ${ms} ms`);
    this.name = "TimeoutError";
  }
}

/** Races a promise against a timer (requestUrl has no timeout of its own). */
export function withTimeout<T>(p: Promise<T>, ms: number | undefined): Promise<T> {
  if (!ms) return p;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** fetch-based transport for Node (scripts, tests). Not for the plugin: fetch hits CORS there. */
export const fetchTransport: Transport = async (req) => {
  const ctrl = new AbortController();
  const timer = req.timeoutMs ? setTimeout(() => ctrl.abort(), req.timeoutMs) : null;
  try {
    const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal: ctrl.signal });
    return { status: res.status, text: await res.text() };
  } catch (e) {
    if (ctrl.signal.aborted) throw new TimeoutError(req.timeoutMs ?? 0);
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
};
