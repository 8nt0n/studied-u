/** HTTP transport: requestUrl in Obsidian (src/obsidian/ai-transport.ts), fetch in Node (scripts/fetch-transport.ts). */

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
  let timer: number | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new TimeoutError(ms)), ms);
  });
  return Promise.race([p, late]).finally(() => window.clearTimeout(timer));
}
