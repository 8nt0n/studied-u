/** Helpers shared by the providers. No Obsidian imports: providers run in the plugin, vitest and node scripts. */
import { type HttpRequest, type HttpResponse, TimeoutError, type Transport } from "../../core/ai/transport";

export function parseJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Models sometimes wrap JSON in ```json fences even in JSON mode. */
export function parseModelJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const t = text.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/i.exec(t);
  const body = fenced ? fenced[1]! : t;
  const first = parseJson(body);
  if (first.ok) return first;
  // DeepSeek's strict tool call once returned a complete object plus one extra "}" (30.10.2026). Cheaper than a retry.
  const end = jsonEnd(body);
  if (end > 0 && /^[\s}\]]+$/.test(body.slice(end))) {
    const repaired = parseJson(body.slice(0, end));
    if (repaired.ok) return repaired;
  }
  return first;
}

/** Index just after the top-level object/array that starts at 0, or -1. String-aware. */
function jsonEnd(s: string): number {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return i + 1;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

/** "http 429 RESOURCE_EXHAUSTED: message" from an OpenAI- or Google-style error body. */
export function httpErrorDetail(res: HttpResponse): string {
  const parsed = parseJson(res.text);
  let msg = "";
  if (parsed.ok && parsed.value && typeof parsed.value === "object") {
    const err = (parsed.value as { error?: Record<string, unknown> }).error;
    if (err && typeof err === "object") {
      const code = [err.status, err.type, err.code].find((x) => typeof x === "string") as string | undefined;
      const m = typeof err.message === "string" ? err.message : "";
      msg = [code, m.slice(0, 300)].filter(Boolean).join(": ");
    }
  }
  if (!msg) msg = res.text.slice(0, 200).replace(/\s+/g, " ");
  return `http ${res.status}${msg ? ` ${msg}` : ""}`;
}

/** Calls the transport; network errors become a `{status: 0}` response, timeouts are rethrown as TimeoutError. */
export async function send(transport: Transport, req: HttpRequest): Promise<HttpResponse> {
  try {
    return await transport(req);
  } catch (e) {
    if (e instanceof TimeoutError) throw e;
    return { status: 0, text: `network error: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export const isImage = (mime: string): boolean => mime.startsWith("image/");
