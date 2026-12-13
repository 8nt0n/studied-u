/** Settings line "this month: 12 fallbacks (8 filter, 3 invalid JSON, 1 timeout)" + cost (plan §9.4). */
import type { AiFallbackReason, LogEvent } from "../model/log";

export interface AiLogSummary {
  fallbacks: number;
  byReason: Partial<Record<AiFallbackReason, number>>;
  /** Fallbacks per subject id (only events that carry a subject). */
  bySubject: Record<string, number>;
  calls: number;
  inTokens: number;
  outTokens: number;
  costUsd: number;
}

export function summarizeAiLog(events: readonly LogEvent[]): AiLogSummary {
  const out: AiLogSummary = { fallbacks: 0, byReason: {}, bySubject: {}, calls: 0, inTokens: 0, outTokens: 0, costUsd: 0 };
  for (const e of events) {
    if (e.ev === "ai_fallback") {
      out.fallbacks++;
      out.byReason[e.reason] = (out.byReason[e.reason] ?? 0) + 1;
      if (e.subject) out.bySubject[e.subject] = (out.bySubject[e.subject] ?? 0) + 1;
    } else if (e.ev === "ai_usage") {
      out.calls++;
      out.inTokens += e.inTokens;
      out.outTokens += e.outTokens;
      out.costUsd += e.costUsd ?? 0;
    }
  }
  out.costUsd = Math.round(out.costUsd * 1e6) / 1e6;
  return out;
}
