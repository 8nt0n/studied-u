/** Cost estimates (plan §9.1). Prices are USD per 1M tokens, from SharedSettings.ai.prices. */
import type { ModelPrice } from "../model/settings";
import type { Usage } from "./types";

/**
 * DeepSeek peak: 01:00–04:00 and 06:00–10:00 UTC, Monday–Friday. Prices double then. Chinese public holidays are
 * off-peak too (docs 30.10.2026); not modelled, so the estimate is too high on those days.
 */
export function isDeepSeekPeak(d: Date): boolean {
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const h = d.getUTCHours();
  return (h >= 1 && h < 4) || (h >= 6 && h < 10);
}

/** Exact key first, then keys with "*" as wildcards (longest pattern first). */
export function findPrice(prices: Record<string, ModelPrice>, model: string): ModelPrice | null {
  if (prices[model]) return prices[model]!;
  const patterns = Object.keys(prices)
    .filter((k) => k.includes("*"))
    .sort((a, b) => b.length - a.length);
  for (const k of patterns) {
    const re = new RegExp(`^${k.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "i");
    if (re.test(model)) return prices[k]!;
  }
  return null;
}

/** Estimated cost in USD, or undefined if the model has no price. DeepSeek cache hits cost 1/50, Gemini's 1/4. */
export function estimateCost(usage: Usage, prices: Record<string, ModelPrice>, at: Date): number | undefined {
  const p = findPrice(prices, usage.model);
  if (!p) return undefined;
  const cached = Math.min(usage.cachedTokens ?? 0, usage.inTokens);
  const cachedPrice = p.cachedInput ?? (usage.provider === "deepseek" ? p.input / 50 : p.input / 4);
  let cost = ((usage.inTokens - cached) * p.input + cached * cachedPrice + usage.outTokens * p.output) / 1e6;
  if (usage.provider === "deepseek" && isDeepSeekPeak(at)) cost *= 2;
  return Math.round(cost * 1e8) / 1e8;
}

/** The next moment (≥ `d`) outside DeepSeek's peak hours; `d` itself if it is off-peak already. */
export function nextDeepSeekOffPeak(d: Date): Date {
  let t = new Date(d.getTime());
  for (let i = 0; i < 48 && isDeepSeekPeak(t); i++) {
    t = new Date(t.getTime());
    t.setUTCHours(t.getUTCHours() + 1, 0, 0, 0);
  }
  return t;
}
