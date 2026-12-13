import type { HttpRequest, HttpResponse, Transport } from "../../src/core/ai/transport";
import { TimeoutError } from "../../src/core/ai/transport";
import { AIRouter, type RouterSettings } from "../../src/core/ai/router";
import { DeepSeekProvider } from "../../src/ai/providers/deepseek";
import { GeminiProvider } from "../../src/ai/providers/gemini";
import { defaultSharedSettings } from "../../src/core/model/settings";
import { fixedClock } from "../../src/core/clock";
import type { LogEventInput } from "../../src/core/model/log";

export type Scripted = HttpResponse | "timeout" | "network" | ((req: HttpRequest) => HttpResponse);

/** Scripted responses per provider host, consumed in order; every request is recorded. */
export function mockTransport(script: { deepseek?: Scripted[]; gemini?: Scripted[] }) {
  const requests: (HttpRequest & { json: any })[] = [];
  const queues = { deepseek: [...(script.deepseek ?? [])], gemini: [...(script.gemini ?? [])] };
  const transport: Transport = async (req) => {
    requests.push({ ...req, json: req.body ? JSON.parse(req.body) : null });
    const q = req.url.includes("deepseek") ? queues.deepseek : queues.gemini;
    const next = q.shift();
    if (!next) throw new Error(`unexpected request to ${req.url}`);
    if (next === "timeout") throw new TimeoutError(req.timeoutMs ?? 1);
    if (next === "network") throw new Error("ECONNRESET");
    return typeof next === "function" ? next(req) : next;
  };
  return { transport, requests, queues };
}

export const json = (status: number, body: unknown): HttpResponse => ({ status, text: JSON.stringify(body) });

/** A DeepSeek strict tool call answer. */
export function dsTool(args: unknown, opts: { finish?: string; usage?: object; raw?: string } = {}): HttpResponse {
  return json(200, {
    model: "deepseek-flash",
    choices: [
      {
        finish_reason: opts.finish ?? "tool_calls",
        message: {
          content: "",
          tool_calls: [{ id: "call_1", type: "function", function: { name: "submit_result", arguments: opts.raw ?? JSON.stringify(args) } }],
        },
      },
    ],
    usage: opts.usage ?? { prompt_tokens: 1000, completion_tokens: 200, prompt_cache_hit_tokens: 0 },
  });
}

export function dsText(content: string, finish = "stop", extra: object = {}): HttpResponse {
  return json(200, {
    model: "deepseek-flash",
    choices: [{ finish_reason: finish, message: { content, ...extra } }],
    usage: { prompt_tokens: 100, completion_tokens: 10 },
  });
}

export function gmText(text: string, opts: { finish?: string; usage?: object; parts?: object[]; block?: string } = {}): HttpResponse {
  return json(200, {
    modelVersion: "gemini-3.5-flash",
    ...(opts.block ? { promptFeedback: { blockReason: opts.block } } : {}),
    candidates: opts.block ? [] : [{ finishReason: opts.finish ?? "STOP", content: { role: "model", parts: opts.parts ?? [{ text }] } }],
    usageMetadata: opts.usage ?? { promptTokenCount: 500, candidatesTokenCount: 100, thoughtsTokenCount: 50 },
  });
}

export const ok = (result: unknown) => ({ status: "ok", result, reason: null });

export const SCHEMA = {
  type: "object",
  properties: { score: { type: "integer", minimum: 0, maximum: 2 }, feedback: { type: "string" }, note: { type: "string" } },
  required: ["score", "feedback"],
};

/** Router with real providers on a mocked transport. Monday 2026-10-26 12:00 UTC = off-peak. */
export function setup(script: { deepseek?: Scripted[]; gemini?: Scripted[] }, o: { dsKey?: string | null; gmKey?: string | null; settings?: Partial<RouterSettings>; at?: string } = {}) {
  const mt = mockTransport(script);
  const shared = defaultSharedSettings();
  const settings: RouterSettings = { triggerWords: shared.triggerWords, ai: shared.ai, ...o.settings };
  const deepseek = new DeepSeekProvider({ transport: mt.transport, apiKey: () => (o.dsKey === undefined ? "ds-test" : o.dsKey) });
  const gemini = new GeminiProvider({ transport: mt.transport, apiKey: () => (o.gmKey === undefined ? "gm-test" : o.gmKey), models: () => settings.ai.geminiModels });
  const events: LogEventInput[] = [];
  const balance: string[] = [];
  const router = new AIRouter({
    providers: { deepseek, gemini },
    settings: () => settings,
    log: (e) => void events.push(e),
    clock: fixedClock(new Date(o.at ?? "2026-10-26T12:00:00Z")),
    onBalanceEmpty: (p) => void balance.push(p),
  });
  return { router, ...mt, events, balance, settings };
}
