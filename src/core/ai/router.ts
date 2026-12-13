/**
 * The AI router (plan §9.2–9.4): job → ordered providers, trigger words → Gemini only, checks 1–5 with fallback,
 * one retry with the validation error for invalid JSON, providers without a key are skipped, every fallback is
 * logged as ai_fallback and every call's token usage as ai_usage (with a cost estimate).
 */
import { type Clock, systemClock } from "../clock";
import type { AiFallbackReason, LogEventInput } from "../model/log";
import type { AiSettings } from "../model/settings";
import { ENVELOPE_INSTRUCTION, checkEnvelope, envelopeSchema } from "./envelope";
import { estimateCost } from "./pricing";
import { findRefusalInValue, findRefusalPhrase, looksLikePolicyReason, startsWithCannotAnswer } from "./refusal";
import { compileTriggers } from "./triggers";
import { TimeoutError } from "./transport";
import type {
  AIFailureReason,
  AIProvider,
  AIResult,
  AssistantTurn,
  Attachment,
  ChatRequest,
  GenerateJSONRequest,
  ProviderId,
  ToolSpec,
  Usage,
} from "./types";

export type AiJob =
  | "extract_stats"
  | "consolidate_stats"
  | "verify_stat"
  | "group_topics"
  | "generate_tasks"
  | "grade_answer"
  | "grade_calc"
  | "generate_calc"
  | "resolve_scope"
  | "explain"
  | "podcast_script"
  | "chat"
  | "exam_analysis"
  | "wrapup_focus"
  | "smoke";

/** Plan §9.2. User decision 25.10.2026: everything (incl. personal data) goes to DeepSeek first. */
export const JOB_ROUTES: Record<AiJob, readonly ProviderId[]> = {
  extract_stats: ["deepseek", "gemini"],
  consolidate_stats: ["deepseek", "gemini"],
  verify_stat: ["deepseek", "gemini"],
  group_topics: ["deepseek", "gemini"],
  generate_tasks: ["deepseek", "gemini"],
  grade_answer: ["deepseek", "gemini"],
  grade_calc: ["deepseek", "gemini"],
  generate_calc: ["deepseek", "gemini"],
  resolve_scope: ["deepseek", "gemini"],
  explain: ["deepseek", "gemini"],
  podcast_script: ["deepseek", "gemini"],
  chat: ["deepseek", "gemini"],
  exam_analysis: ["deepseek", "gemini"],
  wrapup_focus: ["deepseek", "gemini"],
  smoke: ["deepseek", "gemini"],
};

/**
 * Thinking for the chat (plan §9.5) and for grading and writing calculations (plan §15.6: the grader has to recompute
 * the working, the generator its reference). Other structured jobs keep it off for the strict tool call.
 */
export const JOB_THINKING: Partial<Record<AiJob, boolean>> = { chat: true, grade_calc: true, generate_calc: true };

/**
 * Jobs whose "declined" is final: the next provider would get the same note text, and a decline there ("nothing to
 * learn in these blocks", "the source lacks the list") is an answer, not a provider failure. A decline that reads like
 * a policy refusal still goes on. Grading, chat, scope and exam analysis keep the fallback.
 */
export const FINAL_DECLINE_JOBS: ReadonlySet<AiJob> = new Set<AiJob>([
  "extract_stats",
  "consolidate_stats",
  "verify_stat",
  "group_topics",
  "generate_tasks",
  "generate_calc",
  "explain",
  "podcast_script",
  "wrapup_focus",
]);

/** The chat agent's way to refuse (plan §9.4). */
export const DECLINE_TOOL: ToolSpec = {
  name: "decline",
  description:
    "Call this instead of answering if you cannot or will not answer completely and correctly, for any reason.",
  parameters: {
    type: "object",
    properties: { reason: { type: "string", description: "short reason" } },
    required: ["reason"],
    additionalProperties: false,
  },
};

export interface RouterSettings {
  triggerWords: string[];
  ai: AiSettings;
}

export interface RouterOptions {
  providers: Partial<Record<ProviderId, AIProvider>>;
  /** Usually () => plugin.data.loadShared(). Read once per request. */
  settings: () => RouterSettings | Promise<RouterSettings>;
  /** Usually (e) => plugin.data.log.append(e). Errors are swallowed. */
  log?: (e: LogEventInput) => unknown;
  clock?: Clock;
  /** HTTP 402 (balance empty): Settings shows a hint. */
  onBalanceEmpty?: (provider: ProviderId) => void;
  /** Extra refusal phrases (check 5). */
  refusalPhrases?: readonly string[];
}

export interface JobOptions {
  /** Subject id, logged with fallbacks (to suggest moving a subject to Gemini). */
  subject?: string;
  /** Use this provider only (chat: the rest of a turn stays on the provider it fell back to). */
  only?: ProviderId;
}

export type JsonJobRequest = Omit<GenerateJSONRequest, "thinking"> & {
  thinking?: boolean;
  /** Fixes a harmless gap in `result` before validation (saves a paid retry). Never sent to the provider. */
  repair?: (result: unknown) => unknown;
};

export interface Attempt {
  provider: ProviderId;
  outcome: "ok" | "skipped" | AIFailureReason;
  detail?: string;
  /** true for the second try after invalid output. */
  retry?: boolean;
  model?: string;
}

export type RoutedResult<T> = AIResult<T> & {
  provider: ProviderId | null;
  attempts: Attempt[];
  /** Trigger word that forced Gemini, if any. */
  trigger: string | null;
  /** Usage of every call made for this request. */
  usages: Usage[];
  costUsd: number;
};

const REFUSAL_HEAD_CHARS = 200;

export function fallbackReason(r: { reason: AIFailureReason; detail: string }): AiFallbackReason {
  switch (r.reason) {
    case "http":
      return /timeout/i.test(r.detail) ? "timeout" : "http_error";
    case "filter":
      return "filter";
    case "invalid":
      return "invalid_json";
    default:
      return "refusal";
  }
}

const isPdf = (f: Attachment): boolean => f.mimeType === "application/pdf";
const isImage = (f: Attachment): boolean => f.mimeType.startsWith("image/");

/** A retry note goes at the END of the prompt so the cached prefix stays the same. */
export function retryPrompt(prompt: string, error: string): string {
  return `${prompt}\n\nYour previous answer was rejected: ${error.slice(0, 600)}\nAnswer again with the complete, valid result.`;
}

type Fail = Extract<AIResult<never>, { ok: false }>;

export class AIRouter {
  private readonly clock: Clock;

  constructor(private readonly opts: RouterOptions) {
    this.clock = opts.clock ?? systemClock;
  }

  /** Which providers would be tried, and why (no calls). */
  async plan(job: AiJob, text: string, files: Attachment[] = []): Promise<{ chain: ProviderId[]; trigger: string | null; skipped: Attempt[] }> {
    const s = await this.opts.settings();
    return this.planWith(s, job, text, files);
  }

  private planWith(s: RouterSettings, job: AiJob, text: string, files: Attachment[], only?: ProviderId) {
    const trigger = compileTriggers(s.triggerWords).find(text);
    const route: readonly ProviderId[] = trigger ? ["gemini"] : only ? [only] : (JOB_ROUTES[job] ?? ["deepseek", "gemini"]);
    const chain: ProviderId[] = [];
    const skipped: Attempt[] = [];
    for (const id of route) {
      const p = this.opts.providers[id];
      if (!p) skipped.push({ provider: id, outcome: "skipped", detail: "not configured" });
      else if (p.available && !p.available()) skipped.push({ provider: id, outcome: "skipped", detail: "no API key" });
      else if (files.some(isPdf) && !p.capabilities.pdf) skipped.push({ provider: id, outcome: "skipped", detail: "no PDF input" });
      else if (files.some(isImage) && !p.capabilities.vision) skipped.push({ provider: id, outcome: "skipped", detail: "no image input" });
      else chain.push(id);
    }
    return { chain, trigger, skipped };
  }

  /** A structured job: the model fills the envelope; `req.schema` is the schema of `result`. */
  async generateJSON<T>(job: AiJob, req: JsonJobRequest, jobOpts: JobOptions = {}): Promise<RoutedResult<T>> {
    const s = await this.opts.settings();
    const { chain, trigger, skipped } = this.planWith(s, job, `${req.system}\n${req.prompt}`, req.files ?? [], jobOpts.only);
    const attempts: Attempt[] = [...skipped];
    const usages: Usage[] = [];
    if (trigger) this.logFallback(job, "deepseek", "gemini", "trigger_word", jobOpts.subject);

    const envReq: GenerateJSONRequest = {
      system: `${ENVELOPE_INSTRUCTION}\n\n${req.system}`,
      prompt: req.prompt,
      schema: envelopeSchema(req.schema),
      files: req.files,
      model: req.model,
      thinking: req.thinking ?? JOB_THINKING[job] ?? false,
    };

    let last: Fail = { ok: false, reason: "http", detail: "no AI provider available (API key missing?)" };
    for (let i = 0; i < chain.length; i++) {
      const id = chain[i]!;
      const provider = this.opts.providers[id]!;
      let prompt = envReq.prompt;
      let result: AIResult<T> | null = null;
      for (let tryNo = 0; tryNo < 2; tryNo++) {
        const r = await this.call(job, provider, () => provider.generateJSON<unknown>({ ...envReq, prompt }), s, usages);
        const outcome = this.checkJson<T>(req.schema, r, req.repair);
        attempts.push({ provider: id, outcome: outcome.ok ? "ok" : outcome.reason, detail: outcome.ok ? undefined : outcome.detail, retry: tryNo > 0 || undefined, model: r.usage?.model });
        if (!outcome.ok && outcome.reason === "invalid" && tryNo === 0) {
          prompt = retryPrompt(envReq.prompt, outcome.detail);
          continue;
        }
        result = outcome;
        break;
      }
      if (result!.ok) return this.finish(result!, id, attempts, trigger, usages);
      last = result as Fail;
      if (last.reason === "declined" && FINAL_DECLINE_JOBS.has(job) && !findRefusalPhrase(last.detail, this.opts.refusalPhrases) && !looksLikePolicyReason(last.detail)) break;
      const next = chain[i + 1];
      if (next) this.logFallback(job, id, next, fallbackReason(last), jobOpts.subject, fallbackReason(last) === "refusal" ? last.detail : undefined);
    }
    return this.finish(last, null, attempts, trigger, usages);
  }

  /** The trigger word in a text, or null. The agent checks the final answer with this: `chat` only sees what goes in. */
  async triggerWord(text: string): Promise<string | null> {
    const s = await this.opts.settings();
    return compileTriggers(s.triggerWords).find(text) ?? null;
  }

  /** The chat agent. Adds the decline tool; thinking on by default. */
  async chat(req: ChatRequest, jobOpts: JobOptions = {}): Promise<RoutedResult<AssistantTurn>> {
    const job: AiJob = "chat";
    const s = await this.opts.settings();
    // Everything the model would see: the messages, tool results (read_note!) and the arguments of its own tool calls.
    const text = req.messages
      .flatMap((m) => [m.content, ...(m.role === "assistant" ? (m.toolCalls ?? []).map((c) => JSON.stringify(c.args)) : [])])
      .join("\n");
    const files = req.messages.flatMap((m) => (m.role === "user" ? (m.files ?? []) : []));
    const { chain, trigger, skipped } = this.planWith(s, job, text, files, jobOpts.only);
    const attempts: Attempt[] = [...skipped];
    const usages: Usage[] = [];
    if (trigger) this.logFallback(job, "deepseek", "gemini", "trigger_word", jobOpts.subject);
    const tools = req.tools.some((t) => t.name === DECLINE_TOOL.name) ? req.tools : [...req.tools, DECLINE_TOOL];
    const full: ChatRequest = { ...req, tools, thinking: req.thinking ?? JOB_THINKING.chat };

    let last: Fail = { ok: false, reason: "http", detail: "no AI provider available (API key missing?)" };
    for (let i = 0; i < chain.length; i++) {
      const id = chain[i]!;
      const provider = this.opts.providers[id]!;
      const r = await this.call(job, provider, () => provider.chat(full), s, usages);
      const outcome = this.checkChat(r);
      attempts.push({ provider: id, outcome: outcome.ok ? "ok" : outcome.reason, detail: outcome.ok ? undefined : outcome.detail, model: r.usage?.model });
      if (outcome.ok) return this.finish(outcome, id, attempts, trigger, usages);
      last = outcome;
      const next = chain[i + 1];
      if (next) this.logFallback(job, id, next, fallbackReason(last), jobOpts.subject, fallbackReason(last) === "refusal" ? last.detail : undefined);
    }
    return this.finish(last, null, attempts, trigger, usages);
  }

  /** Runs one provider call: exceptions → http failure (check 1), usage → ai_usage, 402 → hint. */
  private async call<T>(job: AiJob, provider: AIProvider, fn: () => Promise<AIResult<T>>, s: RouterSettings, usages: Usage[]): Promise<AIResult<T>> {
    let r: AIResult<T>;
    try {
      r = await fn();
    } catch (e) {
      const detail = e instanceof TimeoutError ? e.message : `transport error: ${e instanceof Error ? e.message : String(e)}`;
      r = { ok: false, reason: "http", detail };
    }
    if (r.usage) {
      usages.push(r.usage);
      const costUsd = estimateCost(r.usage, s.ai.prices, this.clock.now());
      if (costUsd !== undefined) this.costCache.set(r.usage, costUsd);
      this.emit({
        ev: "ai_usage",
        job,
        provider: r.usage.provider,
        model: r.usage.model,
        inTokens: r.usage.inTokens,
        outTokens: r.usage.outTokens,
        ...(r.usage.cachedTokens ? { cachedTokens: r.usage.cachedTokens } : {}),
        ...(costUsd !== undefined ? { costUsd } : {}),
      });
    }
    if (!r.ok && r.reason === "http" && /\b402\b/.test(r.detail)) this.opts.onBalanceEmpty?.(provider.id);
    return r;
  }

  /** Checks 3–5 on a structured answer. */
  private checkJson<T>(schema: object, r: AIResult<unknown>, repair?: (result: unknown) => unknown): AIResult<T> {
    if (!r.ok) {
      if (r.reason === "invalid") {
        // Only the head: generated text may quote such a phrase, and a broken long answer deserves its retry.
        const phrase = findRefusalPhrase((r.raw ?? "").slice(0, REFUSAL_HEAD_CHARS), this.opts.refusalPhrases);
        if (phrase) return { ok: false, reason: "refusal-text", detail: `refusal phrase "${phrase}"`, usage: r.usage, raw: r.raw };
      }
      return r;
    }
    let value = r.value;
    if (repair && value && typeof value === "object" && (value as { status?: unknown }).status === "ok" && "result" in value)
      value = { ...value, result: repair((value as { result: unknown }).result) };
    const env = checkEnvelope<T>(schema, value);
    if (env.kind === "declined") return { ok: false, reason: "declined", detail: env.reason, usage: r.usage };
    if (env.kind === "invalid") {
      const phrase = findRefusalInValue(r.value, this.opts.refusalPhrases);
      if (phrase) return { ok: false, reason: "refusal-text", detail: `refusal phrase "${phrase}"`, usage: r.usage };
      return { ok: false, reason: "invalid", detail: env.error, usage: r.usage };
    }
    const phrase = findRefusalInValue(env.value, this.opts.refusalPhrases);
    if (phrase) return { ok: false, reason: "refusal-text", detail: `refusal phrase "${phrase}"`, usage: r.usage };
    return { ok: true, value: env.value, usage: r.usage };
  }

  /** Checks 4–5 on a chat turn. */
  private checkChat(r: AIResult<AssistantTurn>): AIResult<AssistantTurn> {
    if (!r.ok) return r;
    const decline = r.value.toolCalls.find((c) => c.name === DECLINE_TOOL.name);
    if (decline) return { ok: false, reason: "declined", detail: String(decline.args.reason ?? "no reason given"), usage: r.usage };
    const marker = startsWithCannotAnswer(r.value.text);
    if (marker) return { ok: false, reason: "declined", detail: marker, usage: r.usage };
    const phrase = findRefusalPhrase(r.value.text.slice(0, 400), this.opts.refusalPhrases);
    if (phrase) return { ok: false, reason: "refusal-text", detail: `refusal phrase "${phrase}"`, usage: r.usage };
    if (!r.value.text.trim() && !r.value.toolCalls.length) return { ok: false, reason: "filter", detail: "empty answer", usage: r.usage };
    return r;
  }

  private finish<T>(r: AIResult<T>, provider: ProviderId | null, attempts: Attempt[], trigger: string | null, usages: Usage[]): RoutedResult<T> {
    let costUsd = 0;
    for (const u of usages) costUsd += this.costCache.get(u) ?? 0;
    return { ...r, provider, attempts, trigger, usages, costUsd: Math.round(costUsd * 1e8) / 1e8 };
  }

  private readonly costCache = new WeakMap<Usage, number>();

  private logFallback(job: string, from: ProviderId, to: ProviderId, reason: AiFallbackReason, subject?: string, detail?: string): void {
    this.emit({ ev: "ai_fallback", job, from, to, reason, ...(subject ? { subject } : {}), ...(detail ? { detail: detail.slice(0, 200) } : {}) });
  }

  private emit(e: LogEventInput): void {
    if (!this.opts.log) return;
    try {
      const p = this.opts.log(e);
      if (p && typeof (p as Promise<unknown>).catch === "function") (p as Promise<unknown>).catch(() => undefined);
    } catch {
      /* logging must never break a request */
    }
  }
}
