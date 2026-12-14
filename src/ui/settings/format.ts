// Text helpers of the Settings page (tested in format.test.ts).
import type { AiLogSummary } from "../../core/ai/summary";
import { locale, tr, trk } from "../../core/i18n";

const REASONS: Record<string, string> = {
  filter: trk("content filter"),
  refusal: trk("refusal"),
  invalid_json: trk("invalid JSON"),
  timeout: trk("timeout"),
  http_error: trk("HTTP error"),
  trigger_word: trk("trigger word"),
};

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString(locale(), { month: "long", year: "numeric", timeZone: "UTC" });
}

export function tokens(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

export function usageLine(s: AiLogSummary): string {
  if (!s.calls) return tr("No AI calls yet.");
  const cost = s.costUsd < 0.01 ? "< $0.01" : `$${s.costUsd.toFixed(2)}`;
  return tr("{n} call · {2} in / {3} out tokens · about {cost}|{n} calls · {2} in / {3} out tokens · about {cost}", { n: s.calls, "2": tokens(s.inTokens), "3": tokens(s.outTokens), cost });
}

export function fallbackLine(s: AiLogSummary): string {
  if (!s.fallbacks) return tr("No fallbacks.");
  const parts = Object.entries(s.byReason)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([r, n]) => `${n} ${tr(REASONS[r] ?? r)}`);
  return tr("{n} fallback ({2})|{n} fallbacks ({2})", { n: s.fallbacks, "2": parts.join(", ") });
}

export function jobsLine(j: { running: string | null; queued: number; failed: number; waitingUntil: string | null }): string {
  const parts: string[] = [];
  if (j.running) parts.push(tr("running: {running}", { running: j.running }));
  if (j.queued) parts.push(tr("{queued} queued", { queued: j.queued }));
  if (j.failed) parts.push(tr("{failed} failed", { failed: j.failed }));
  if (j.waitingUntil) parts.push(tr("waiting until {0}", { "0": new Date(j.waitingUntil).toLocaleString(locale(), { weekday: "short", hour: "2-digit", minute: "2-digit" }) }));
  return parts.length ? parts.join(" · ") : tr("No background jobs.");
}
