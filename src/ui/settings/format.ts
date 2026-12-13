// Text helpers of the Settings page (tested in format.test.ts).
import type { AiLogSummary } from "../../core/ai/summary";

const REASONS: Record<string, string> = {
  filter: "content filter",
  refusal: "refusal",
  invalid_json: "invalid JSON",
  timeout: "timeout",
  http_error: "HTTP error",
  trigger_word: "trigger word",
};

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function tokens(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

export function usageLine(s: AiLogSummary): string {
  if (!s.calls) return "No AI calls yet.";
  const cost = s.costUsd < 0.01 ? "< $0.01" : `$${s.costUsd.toFixed(2)}`;
  return `${s.calls} call${s.calls === 1 ? "" : "s"} · ${tokens(s.inTokens)} in / ${tokens(s.outTokens)} out tokens · about ${cost}`;
}

export function fallbackLine(s: AiLogSummary): string {
  if (!s.fallbacks) return "No fallbacks.";
  const parts = Object.entries(s.byReason)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([r, n]) => `${n} ${REASONS[r] ?? r}`);
  return `${s.fallbacks} fallback${s.fallbacks === 1 ? "" : "s"} (${parts.join(", ")})`;
}

export function jobsLine(j: { running: string | null; queued: number; failed: number; waitingUntil: string | null }): string {
  const parts: string[] = [];
  if (j.running) parts.push(`running: ${j.running}`);
  if (j.queued) parts.push(`${j.queued} queued`);
  if (j.failed) parts.push(`${j.failed} failed`);
  if (j.waitingUntil) parts.push(`waiting until ${new Date(j.waitingUntil).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`);
  return parts.length ? parts.join(" · ") : "No background jobs.";
}
