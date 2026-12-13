/** AI provider contract (plan §9.5). Providers live in src/ai/providers and only talk through a Transport. */

export type ProviderId = "deepseek" | "gemini";

export interface Usage {
  provider: ProviderId;
  model: string;
  /** All input tokens, including cache hits. */
  inTokens: number;
  /** Output tokens including thinking. */
  outTokens: number;
  /** Input tokens served from the provider's prompt cache. */
  cachedTokens?: number;
}

/** A file sent with a request. `data` is base64 without the data: prefix. */
export interface Attachment {
  mimeType: string;
  data: string;
  name?: string;
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  /** Gemini's thoughtSignature; must go back with the call in later turns. */
  signature?: string;
}

export type Message =
  | { role: "system"; content: string }
  | { role: "user"; content: string; files?: Attachment[] }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[]; reasoning?: string }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON schema of the arguments (an object schema). */
  parameters: object;
}

export interface AssistantTurn {
  text: string;
  toolCalls: ToolCall[];
  /** DeepSeek's reasoning_content; must be passed back in later turns when tools are used. */
  reasoning?: string;
}

export interface GenerateJSONRequest {
  system: string;
  prompt: string;
  schema: object;
  files?: Attachment[];
  model?: string;
  thinking?: boolean;
}

export interface ChatRequest {
  messages: Message[];
  tools: ToolSpec[];
  model?: string;
  thinking?: boolean;
}

export type AIFailureReason = "http" | "filter" | "invalid" | "declined" | "refusal-text";

/**
 * `raw` (additive to the plan) carries the raw model text on "invalid" results, so the router can run the
 * refusal-phrase check (§9.4 check 5) on output that ignored the format.
 */
export interface SpeechTurn {
  speaker: string;
  text: string;
}

export type AIResult<T> =
  | { ok: true; value: T; usage: Usage }
  | { ok: false; reason: AIFailureReason; detail: string; usage?: Usage; raw?: string };

export interface ProviderCapabilities {
  vision: boolean;
  pdf: boolean;
  strictSchema: boolean;
  tools: boolean;
}

export interface AIProvider {
  id: ProviderId;
  capabilities: ProviderCapabilities;
  /** Additive: false when no API key is set; the router skips the provider then. */
  available?(): boolean;
  /**
   * Returns the parsed JSON the model produced (not yet validated: the router does that).
   * "invalid" = not parseable JSON (raw text in `raw`).
   */
  generateJSON<T>(req: GenerateJSONRequest): Promise<AIResult<T>>;
  chat(req: ChatRequest): Promise<AIResult<AssistantTurn>>;
}
