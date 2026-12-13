/**
 * DeepSeek through its OpenAI-compatible API (plan §9.1, §9.5). Works for other OpenAI-compatible providers too.
 * - Structured jobs: forced strict tool call `submit_result` on `<base>/beta/chat/completions`, thinking disabled unless
 *   the job asks for it (no job does: 4–5× the price, docs/extraction-eval.md; a forced tool is not allowed then, so
 *   tool_choice is "auto" and the router's schema check takes its place). The schema must be strict
 *   (every property required, additionalProperties false); the router passes `envelopeSchema(...)`, which is. The live
 *   API accepts `{type: "null"}` in anyOf although the docs don't list it. Strict does not guarantee valid JSON: one
 *   answer had an extra "}" (`parseModelJson` repairs that).
 * - Chat: `<base>/chat/completions` with normal tools, thinking on unless `thinking: false`.
 * - Images as image_url data URLs (deepseek-flash only); PDFs are not supported (render pages to images).
 * - finish_reason: content_filter / empty → "filter"; insufficient_system_resource / aborted → "http" (overload);
 *   length → "invalid" (cut off).
 */
import type { Transport } from "../../core/ai/transport";
import type {
  AIProvider,
  AIResult,
  AssistantTurn,
  Attachment,
  ChatRequest,
  GenerateJSONRequest,
  Message,
  ToolCall,
  Usage,
} from "../../core/ai/types";
import { httpErrorDetail, isImage, parseJson, parseModelJson, send } from "./http";

export const SUBMIT_TOOL = "submit_result";
export const DEEPSEEK_VISION_MODEL = "deepseek-flash";

export interface DeepSeekOptions {
  transport: Transport;
  apiKey: () => string | null;
  /** Default https://api.deepseek.com; a function is read per request, null = default (dev proxy). */
  baseUrl?: string | (() => string | null);
  model?: () => string;
  timeoutMs?: () => number;
  maxTokens?: number;
}

interface OaChoice {
  finish_reason?: string;
  message?: {
    content?: string | null;
    reasoning_content?: string | null;
    tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
  };
}

interface OaResponse {
  model?: string;
  choices?: OaChoice[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number };
}

type Fail = Extract<AIResult<never>, { ok: false }>;

export class DeepSeekProvider implements AIProvider {
  readonly id = "deepseek" as const;
  readonly capabilities = { vision: true, pdf: false, strictSchema: true, tools: true };

  constructor(private readonly opts: DeepSeekOptions) {}

  private get base(): string {
    const b = typeof this.opts.baseUrl === "function" ? this.opts.baseUrl() : this.opts.baseUrl;
    return (b ?? "https://api.deepseek.com").replace(/\/+$/, "");
  }

  available(): boolean {
    return !!this.opts.apiKey();
  }

  private model(req: { model?: string }, files: Attachment[] = []): string {
    if (files.some((f) => isImage(f.mimeType))) return DEEPSEEK_VISION_MODEL;
    return req.model ?? this.opts.model?.() ?? "deepseek-flash";
  }

  private async post(path: string, body: object): Promise<{ ok: true; json: OaResponse } | Fail> {
    const key = this.opts.apiKey();
    if (!key) return { ok: false, reason: "http", detail: "no API key" };
    const res = await send(this.opts.transport, {
      url: `${this.base}${path}`,
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      timeoutMs: this.opts.timeoutMs?.(),
    });
    if (res.status !== 200) return { ok: false, reason: "http", detail: res.status === 0 ? res.text : httpErrorDetail(res) };
    const parsed = parseJson(res.text);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== "object")
      return { ok: false, reason: "http", detail: "http 200 with a non-JSON body" };
    return { ok: true, json: parsed.value as OaResponse };
  }

  private usage(json: OaResponse, model: string): Usage {
    const u = json.usage ?? {};
    return {
      provider: "deepseek",
      model: json.model || model,
      inTokens: u.prompt_tokens ?? 0,
      outTokens: u.completion_tokens ?? 0,
      ...(u.prompt_cache_hit_tokens ? { cachedTokens: u.prompt_cache_hit_tokens } : {}),
    };
  }

  /** Check 2. */
  private finishProblem(choice: OaChoice | undefined, usage: Usage): Fail | null {
    const fr = choice?.finish_reason;
    if (!choice) return { ok: false, reason: "filter", detail: "no choices in the response", usage };
    if (fr === "content_filter") return { ok: false, reason: "filter", detail: "finish_reason content_filter", usage };
    if (fr === "insufficient_system_resource" || fr === "aborted")
      return { ok: false, reason: "http", detail: `finish_reason ${fr}`, usage };
    return null;
  }

  async generateJSON<T>(req: GenerateJSONRequest): Promise<AIResult<T>> {
    const files = req.files ?? [];
    if (files.some((f) => !isImage(f.mimeType)))
      return { ok: false, reason: "http", detail: "DeepSeek accepts images only (render PDF pages first)" };
    const model = this.model(req, files);
    const userContent = files.length
      ? [
          { type: "text", text: req.prompt },
          ...files.map((f) => ({ type: "image_url", image_url: { url: `data:${f.mimeType};base64,${f.data}` } })),
        ]
      : req.prompt;
    const body = {
      model,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: userContent },
      ],
      tools: [
        {
          type: "function",
          function: { name: SUBMIT_TOOL, description: "Submit the answer envelope.", strict: true, parameters: req.schema },
        },
      ],
      // Forcing a tool is not allowed with thinking on; "auto" + the result check in the router take its place.
      tool_choice: req.thinking ? "auto" : { type: "function", function: { name: SUBMIT_TOOL } },
      thinking: { type: req.thinking ? "enabled" : "disabled" },
      ...(this.opts.maxTokens ? { max_tokens: this.opts.maxTokens } : {}),
    };
    const r = await this.post("/beta/chat/completions", body);
    if (!r.ok) return r;
    const usage = this.usage(r.json, model);
    const choice = r.json.choices?.[0];
    const problem = this.finishProblem(choice, usage);
    if (problem) return problem;
    const call = choice!.message?.tool_calls?.find((c) => c.function?.name === SUBMIT_TOOL) ?? choice!.message?.tool_calls?.[0];
    const raw = call?.function?.arguments ?? choice!.message?.content ?? "";
    if (!raw.trim()) return { ok: false, reason: "filter", detail: "empty content", usage };
    const parsed = parseModelJson(raw);
    if (!parsed.ok) {
      const detail = choice!.finish_reason === "length" ? "output cut off (finish_reason length)" : `not valid JSON: ${parsed.error}`;
      return { ok: false, reason: "invalid", detail, usage, raw };
    }
    return { ok: true, value: parsed.value as T, usage };
  }

  async chat(req: ChatRequest): Promise<AIResult<AssistantTurn>> {
    const files = req.messages.flatMap((m) => (m.role === "user" ? (m.files ?? []) : []));
    const model = this.model(req, files);
    const body = {
      model,
      messages: req.messages.map((m) => toOpenAiMessage(m, req.thinking !== false && req.tools.length > 0)),
      ...(req.tools.length
        ? { tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })) }
        : {}),
      thinking: { type: req.thinking === false ? "disabled" : "enabled" },
      ...(this.opts.maxTokens ? { max_tokens: this.opts.maxTokens } : {}),
    };
    const r = await this.post("/chat/completions", body);
    if (!r.ok) return r;
    const usage = this.usage(r.json, model);
    const choice = r.json.choices?.[0];
    const problem = this.finishProblem(choice, usage);
    if (problem) return problem;
    const msg = choice!.message ?? {};
    const toolCalls: ToolCall[] = [];
    for (const [i, c] of (msg.tool_calls ?? []).entries()) {
      const args = parseJson(c.function?.arguments || "{}");
      if (!args.ok) return { ok: false, reason: "invalid", detail: `tool call arguments: ${args.error}`, usage, raw: c.function?.arguments };
      toolCalls.push({ id: c.id ?? `call_${i}`, name: c.function?.name ?? "", args: (args.value ?? {}) as Record<string, unknown> });
    }
    if (choice!.finish_reason === "length" && !toolCalls.length)
      return { ok: false, reason: "invalid", detail: "output cut off (finish_reason length)", usage, raw: msg.content ?? "" };
    return {
      ok: true,
      value: { text: msg.content ?? "", toolCalls, ...(msg.reasoning_content ? { reasoning: msg.reasoning_content } : {}) },
      usage,
    };
  }
}

/**
 * With tools + thinking DeepSeek wants reasoning_content back on every assistant message of the history, else HTTP 400
 * (docs 30.10.2026). An assistant turn answered by Gemini has none, so it gets an empty one.
 */
function toOpenAiMessage(m: Message, needsReasoning: boolean): object {
  switch (m.role) {
    case "system":
      return { role: "system", content: m.content };
    case "user":
      return m.files?.length
        ? {
            role: "user",
            content: [
              { type: "text", text: m.content },
              ...m.files.filter((f) => isImage(f.mimeType)).map((f) => ({ type: "image_url", image_url: { url: `data:${f.mimeType};base64,${f.data}` } })),
            ],
          }
        : { role: "user", content: m.content };
    case "assistant":
      return {
        role: "assistant",
        content: m.content,
        ...(m.reasoning ? { reasoning_content: m.reasoning } : needsReasoning ? { reasoning_content: "" } : {}),
        ...(m.toolCalls?.length
          ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) }
          : {}),
      };
    case "tool":
      return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
  }
}
