/** Builds the router with both providers. Platform-free: pass the transport (requestUrl in Obsidian, fetch in Node). */
import { AIRouter, type RouterOptions, type RouterSettings } from "../core/ai/router";
import type { Transport } from "../core/ai/transport";
import { DeepSeekProvider } from "./providers/deepseek";
import { GeminiProvider } from "./providers/gemini";

export interface AiLayerOptions extends Omit<RouterOptions, "providers" | "settings"> {
  transport: Transport;
  keys: { deepseek: () => string | null; gemini: () => string | null };
  settings: () => RouterSettings | Promise<RouterSettings>;
  /** Dev proxy base URLs, read per request; null = the real API. */
  baseUrls?: () => { deepseek: string; gemini: string } | null;
}

export interface AiLayer {
  router: AIRouter;
  deepseek: DeepSeekProvider;
  gemini: GeminiProvider;
}

export function createAiLayer(o: AiLayerOptions): AiLayer {
  // Providers need model lists / timeouts synchronously; the router refreshes this cache on every request.
  let cached: RouterSettings | null = null;
  const settings = async (): Promise<RouterSettings> => (cached = await o.settings());
  const deepseek = new DeepSeekProvider({
    transport: o.transport,
    apiKey: o.keys.deepseek,
    baseUrl: () => o.baseUrls?.()?.deepseek ?? null,
    model: () => cached?.ai.deepseekModel ?? "deepseek-flash",
    timeoutMs: () => cached?.ai.timeoutMs ?? 60_000,
  });
  const gemini = new GeminiProvider({
    transport: o.transport,
    apiKey: o.keys.gemini,
    baseUrl: () => o.baseUrls?.()?.gemini ?? null,
    models: () => cached?.ai.geminiModels ?? ["gemini-3.5-flash"],
    timeoutMs: () => cached?.ai.timeoutMs ?? 60_000,
  });
  const router = new AIRouter({ ...o, providers: { deepseek, gemini }, settings });
  return { router, deepseek, gemini };
}
