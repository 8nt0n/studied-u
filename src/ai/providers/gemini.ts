/**
 * Gemini generateContent (plan §9.1, §9.5): JSON via responseMimeType + responseJsonSchema (schema enforced),
 * images and PDFs inline. Models are tried in order (settings ai.geminiModels): 429 / 500 / 503 / 404 / timeout move
 * on to the next model (free tier: Pro models have quota 0, new Flash models are often overloaded).
 * Blocks (promptFeedback.blockReason, finishReason SAFETY …) → "filter". `speak` is the one call that isn't text: the
 * podcast voices.
 */
import { TimeoutError, type Transport } from "../../core/ai/transport";
import type { AIProvider, AIResult, AssistantTurn, ChatRequest, GenerateJSONRequest, Message, SpeechTurn, ToolCall, Usage } from "../../core/ai/types";
import { httpErrorDetail, parseJson, parseModelJson, send } from "./http";

export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const RETRY_NEXT_MODEL = new Set([404, 429, 500, 503, 0]);
/**
 * Gemini wants a thoughtSignature on function calls in the history. Calls made by DeepSeek earlier in the turn (a trigger
 * word in a tool result moved the turn here) have none; this placeholder skips the check (accepted live 30.10.2026).
 */
export const FOREIGN_CALL_SIGNATURE = "skip_thought_signature_validator";
/** Speech models in order of preference; these work on the free tier (01.11.2026). */
export const SPEECH_MODELS = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"];
/** A minute of audio took about 20 s to make. */
const SPEECH_TIMEOUT_MS = 120_000;
const BLOCK_FINISH = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY", "LANGUAGE"]);

export interface GeminiOptions {
  transport: Transport;
  apiKey: () => string | null;
  /** Ordered fallback list; default ["gemini-3.5-flash"]. */
  models?: () => string[];
  timeoutMs?: () => number;
  /** A function is read per request, null = default (dev proxy). */
  baseUrl?: string | (() => string | null);
}

interface GPart {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
}

interface GResponse {
  modelVersion?: string;
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: GPart[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; cachedContentTokenCount?: number };
}

type Fail = Extract<AIResult<never>, { ok: false }>;

export class GeminiProvider implements AIProvider {
  readonly id = "gemini" as const;
  readonly capabilities = { vision: true, pdf: true, strictSchema: true, tools: true };

  constructor(private readonly opts: GeminiOptions) {}

  private get base(): string {
    const b = typeof this.opts.baseUrl === "function" ? this.opts.baseUrl() : this.opts.baseUrl;
    return (b ?? GEMINI_BASE).replace(/\/+$/, "");
  }

  available(): boolean {
    return !!this.opts.apiKey();
  }

  private models(req: { model?: string }): string[] {
    if (req.model) return [req.model];
    const list = this.opts.models?.() ?? [];
    return list.length ? list : ["gemini-3.5-flash"];
  }

  /** Tries each model; returns the first 200 response (parsed) or the collected errors. */
  private async post(models: string[], body: object, timeoutMs = this.opts.timeoutMs?.()): Promise<{ ok: true; json: GResponse; model: string } | Fail> {
    const key = this.opts.apiKey();
    if (!key) return { ok: false, reason: "http", detail: "no API key" };
    const errors: string[] = [];
    for (const model of models) {
      let res;
      try {
        res = await send(this.opts.transport, {
          url: `${this.base}/models/${encodeURIComponent(model)}:generateContent`,
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify(body),
          timeoutMs,
        });
      } catch (e) {
        if (!(e instanceof TimeoutError)) throw e;
        errors.push(`${model}: ${e.message}`);
        continue;
      }
      if (res.status === 200) {
        const parsed = parseJson(res.text);
        if (!parsed.ok || !parsed.value || typeof parsed.value !== "object")
          return { ok: false, reason: "http", detail: `${model}: http 200 with a non-JSON body` };
        return { ok: true, json: parsed.value as GResponse, model };
      }
      const detail = res.status === 0 ? res.text : httpErrorDetail(res);
      errors.push(`${model}: ${detail}`);
      if (!RETRY_NEXT_MODEL.has(res.status)) break;
    }
    return { ok: false, reason: "http", detail: errors.join("; ") };
  }

  private usage(json: GResponse, model: string): Usage {
    const u = json.usageMetadata ?? {};
    return {
      provider: "gemini",
      model,
      inTokens: u.promptTokenCount ?? 0,
      outTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
      ...(u.cachedContentTokenCount ? { cachedTokens: u.cachedContentTokenCount } : {}),
    };
  }

  /** Check 2 for Gemini: prompt blocked, no candidate, safety finish. */
  private blockProblem(json: GResponse, usage: Usage): Fail | null {
    if (json.promptFeedback?.blockReason) return { ok: false, reason: "filter", detail: `prompt blocked: ${json.promptFeedback.blockReason}`, usage };
    const c = json.candidates?.[0];
    if (!c) return { ok: false, reason: "filter", detail: "no candidates in the response", usage };
    if (c.finishReason && BLOCK_FINISH.has(c.finishReason)) return { ok: false, reason: "filter", detail: `finishReason ${c.finishReason}`, usage };
    return null;
  }

  async generateJSON<T>(req: GenerateJSONRequest): Promise<AIResult<T>> {
    const parts: object[] = (req.files ?? []).map((f) => ({ inlineData: { mimeType: f.mimeType, data: f.data } }));
    parts.push({ text: req.prompt });
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: req.schema },
    };
    const r = await this.post(this.models(req), body);
    if (!r.ok) return r;
    const usage = this.usage(r.json, r.model);
    const problem = this.blockProblem(r.json, usage);
    if (problem) return problem;
    const cand = r.json.candidates![0]!;
    const raw = (cand.content?.parts ?? []).filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
    if (!raw.trim()) return { ok: false, reason: "filter", detail: "empty content", usage };
    const parsed = parseModelJson(raw);
    if (!parsed.ok) {
      const detail = cand.finishReason === "MAX_TOKENS" ? "output cut off (MAX_TOKENS)" : `not valid JSON: ${parsed.error}`;
      return { ok: false, reason: "invalid", detail, usage, raw };
    }
    return { ok: true, value: parsed.value as T, usage };
  }

  /** Two-person speech. `voices` maps every speaker to a prebuilt voice; the audio comes back as base64. */
  async speak(turns: readonly SpeechTurn[], voices: Readonly<Record<string, string>>): Promise<AIResult<{ data: string; mimeType: string }>> {
    const body = {
      contents: [{ parts: turns.map((t) => ({ text: t.text, speechMetadata: { speaker: t.speaker } })) }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: Object.entries(voices).map(([speaker, voiceName]) => ({ speaker, voiceConfig: { prebuiltVoiceConfig: { voiceName } } })),
          },
        },
      },
    };
    const r = await this.post(SPEECH_MODELS, body, Math.max(this.opts.timeoutMs?.() ?? 0, SPEECH_TIMEOUT_MS));
    if (!r.ok) return r;
    const usage = this.usage(r.json, r.model);
    const problem = this.blockProblem(r.json, usage);
    if (problem) return problem;
    const audio = r.json.candidates![0]!.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!audio?.data) return { ok: false, reason: "filter", detail: "no audio in the response", usage };
    return { ok: true, value: { data: audio.data, mimeType: audio.mimeType ?? "" }, usage };
  }

  async chat(req: ChatRequest): Promise<AIResult<AssistantTurn>> {
    const system = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const body = {
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents: toGeminiContents(req.messages),
      ...(req.tools.length
        ? { tools: [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }] }
        : {}),
    };
    const r = await this.post(this.models(req), body);
    if (!r.ok) return r;
    const usage = this.usage(r.json, r.model);
    const problem = this.blockProblem(r.json, usage);
    if (problem) return problem;
    const cand = r.json.candidates![0]!;
    const parts = cand.content?.parts ?? [];
    const text = parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
    const toolCalls: ToolCall[] = parts
      .filter((p) => p.functionCall)
      .map((p, i) => ({
        id: p.functionCall!.id ?? `call_${i}`,
        name: p.functionCall!.name ?? "",
        args: p.functionCall!.args ?? {},
        ...(p.thoughtSignature ? { signature: p.thoughtSignature } : {}),
      }));
    if (cand.finishReason === "MAX_TOKENS" && !toolCalls.length)
      return { ok: false, reason: "invalid", detail: "output cut off (MAX_TOKENS)", usage, raw: text };
    return { ok: true, value: { text, toolCalls }, usage };
  }
}

function toGeminiContents(messages: Message[]): object[] {
  const out: { role: string; parts: object[] }[] = [];
  const push = (role: string, parts: object[]): void => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else out.push({ role, parts });
  };
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "user")
      push("user", [...(m.files ?? []).map((f) => ({ inlineData: { mimeType: f.mimeType, data: f.data } })), { text: m.content }]);
    else if (m.role === "assistant")
      push("model", [
        ...(m.content ? [{ text: m.content }] : []),
        ...(m.toolCalls ?? []).map((c, i) => ({
          functionCall: { name: c.name, args: c.args },
          ...(c.signature ? { thoughtSignature: c.signature } : i === 0 ? { thoughtSignature: FOREIGN_CALL_SIGNATURE } : {}),
        })),
      ]);
    else push("user", [{ functionResponse: { name: m.name, response: { result: m.content } } }]);
  }
  return out;
}
