/**
 * One chat turn (plan §9.3, §9.4, §9.6): router chat job with tools, at most MAX_TOOL_ROUNDS rounds.
 *
 * Routing: the router scans everything it is sent (message, history, tool results, tool arguments) for trigger words on
 * every round, so a note with a trigger word moves the rest of the turn to Gemini; `triggered` then marks the
 * conversation sensitive, because chat has no neutral source block (spike 6).
 * Once a round ran on Gemini the turn stays there: DeepSeek rejects tool-call history without reasoning_content.
 */

import type { AIRouter, RoutedResult } from "../ai/router";
import { stripOptionalNulls, validateSchema } from "../ai/schema";
import type { AssistantTurn, Message, ProviderId, ToolCall, Usage } from "../ai/types";
import type { ChatCard, ChatError, ChatSource } from "./model";
import { stripMemo } from "./model";
import { linkedPaths, noteTitle } from "./text";
import type { ChatTool, EventRename, ToolOutcome } from "./tools";
import { tr } from "../i18n";

export const MAX_TOOL_ROUNDS = 6;
/** Longest tool result sent to the model. */
export const MAX_TOOL_RESULT_CHARS = 8000;
/** A tool works on local files and the planner; past this something is stuck. */
export const TOOL_TIMEOUT_MS = 30_000;
/** Requests have their own timeout (ai.timeoutMs), this bounds the whole turn. Checked between rounds. */
export const TURN_DEADLINE_MS = 180_000;

export type ChatProgress = { phase: "thinking" } | { phase: "tool"; tool: string };

export interface TurnInput {
  router: Pick<AIRouter, "chat"> & Partial<Pick<AIRouter, "triggerWord">>;
  tools: readonly ChatTool[];
  system: string;
  /** Earlier turns (historyMessages). */
  history: readonly Message[];
  user: string;
  /** The conversation is already on Gemini only. */
  sensitive?: boolean;
  subject?: string;
  maxRounds?: number;
  onProgress?: (p: ChatProgress) => void;
  /** Checked between rounds ("New chat" while a turn runs). */
  stopped?: () => boolean;
  /** A trigger word was seen; called at once, so the route survives a turn that never finishes. */
  onTriggered?: () => void | Promise<void>;
  toolTimeoutMs?: number;
  turnDeadlineMs?: number;
  nowMs?: () => number;
}

export interface TurnResult {
  text: string;
  reasoning?: string;
  cards: ChatCard[];
  sources: ChatSource[];
  provider: ProviderId | null;
  error?: ChatError;
  /** A trigger word was seen in this turn. */
  triggered: boolean;
  /** DeepSeek brought up a trigger word in this answer and Gemini could not redo it. */
  unchecked?: boolean;
  /** Events whose id changed, for cards of earlier turns. */
  renames: EventRename[];
  navigate?: { route: string; params?: Record<string, string> };
  toolCalls: { name: string; args: Record<string, unknown>; result: unknown }[];
  rounds: number;
  usages: Usage[];
  costUsd: number;
}

/** Turns a failed router result into something the UI can say. */
export function classifyFailure(r: RoutedResult<unknown>): ChatError {
  if (r.ok) return { kind: "failed", message: "" };
  const tried = r.attempts.filter((a) => a.outcome !== "skipped");
  if (!tried.length) {
    if (r.trigger) return { kind: "needs-gemini", message: tr("This topic only goes to Gemini (it is on the trigger word list), and no Gemini key is set. Add one in Settings › AI.") };
    return { kind: "no-key", message: tr("No AI key is set yet. Add a DeepSeek or Gemini key in Settings › AI.") };
  }
  const details = [r.detail, ...tried.map((a) => a.detail ?? "")].join(" ");
  if (r.reason === "declined" || r.reason === "refusal-text") return { kind: "declined", message: tr("The AI could not answer this{0}", { "0": r.reason === "declined" && r.detail ? `: ${r.detail}` : "." }) };
  if (/\b(402|429)\b|RESOURCE_EXHAUSTED|Insufficient Balance/i.test(details)) return { kind: "quota", message: tr("The AI's quota or balance is used up. Try again later or check your keys in Settings › AI.") };
  if (/\b(500|502|503|504|529)\b|UNAVAILABLE|overloaded/i.test(details)) return { kind: "busy", message: tr("The AI is overloaded right now. Try again in a minute.") };
  if (/network error|transport error|timed? ?out/i.test(details)) return { kind: "offline", message: tr("No connection to the AI. Check your internet and send it again.") };
  return { kind: "failed", message: tr("The AI request failed ({0}).", { "0": r.detail.slice(0, 120) }) };
}

async function runTool(tool: ChatTool | undefined, call: ToolCall, timeoutMs: number): Promise<ToolOutcome> {
  if (!tool) return { result: { error: `Unknown tool ${call.name}.` } };
  // Models write null for an optional argument as often as they leave it out.
  const args = stripOptionalNulls(tool.spec.parameters, call.args) as Record<string, unknown>;
  const problems = validateSchema(tool.spec.parameters, args);
  if (problems.length) return { result: { error: `Bad arguments: ${problems.join("; ").slice(0, 300)}` } };
  let timer: number | undefined;
  const late = new Promise<ToolOutcome>((resolve) => {
    timer = window.setTimeout(() => resolve({ result: { error: `${call.name} took too long.` } }), timeoutMs);
  });
  try {
    return await Promise.race([tool.run(args), late]);
  } catch (e) {
    return { result: { error: e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300) } };
  } finally {
    window.clearTimeout(timer);
  }
}

function toolContent(result: unknown): string {
  const s = JSON.stringify(result ?? null);
  return s.length > MAX_TOOL_RESULT_CHARS ? `${s.slice(0, MAX_TOOL_RESULT_CHARS)}… (cut)` : s;
}

export async function runTurn(input: TurnInput): Promise<TurnResult> {
  const max = input.maxRounds ?? MAX_TOOL_ROUNDS;
  const messages: Message[] = [{ role: "system", content: input.system }, ...input.history, { role: "user", content: input.user }];
  const specs = input.tools.map((t) => t.spec);
  const byName = new Map(input.tools.map((t) => [t.spec.name, t]));
  const done = new Map<string, ToolOutcome>();
  const out: TurnResult = { text: "", cards: [], sources: [], provider: null, triggered: false, renames: [], toolCalls: [], rounds: 0, usages: [], costUsd: 0 };
  let only: ProviderId | undefined = input.sensitive ? "gemini" : undefined;
  const nowMs = input.nowMs ?? Date.now;
  const started = nowMs();
  const deadline = input.turnDeadlineMs ?? TURN_DEADLINE_MS;
  /** DeepSeek's final answer while Gemini redoes it: the fallback if Gemini cannot. */
  let held: string | null = null;

  const noteTrigger = async (): Promise<void> => {
    if (out.triggered) return;
    out.triggered = true;
    await input.onTriggered?.();
  };

  const finish = (): TurnResult => {
    const seen = new Set(out.sources.map((s) => s.path));
    for (const p of linkedPaths(out.text)) {
      if (seen.has(p)) continue;
      seen.add(p);
      out.sources.push({ path: p, title: noteTitle(p) });
    }
    return out;
  };

  const scan = async (text: string): Promise<void> => {
    if (!out.triggered && (await input.router.triggerWord?.(text))) await noteTrigger();
  };

  await scan(input.user);
  for (let round = 0; ; round++) {
    if (input.stopped?.()) {
      out.error = { kind: "stopped", message: "Stopped." };
      return finish();
    }
    if (round > 0 && nowMs() - started > deadline) {
      out.error = { kind: "failed", message: tr("This took too long and was stopped. Send it again.") };
      return finish();
    }
    input.onProgress?.({ phase: "thinking" });
    // Last round: no more tools, the model has to answer with what it has (the router still adds decline).
    const last = round >= max;
    const r = await input.router.chat({ messages, tools: last ? [] : specs }, { ...(input.subject ? { subject: input.subject } : {}), ...(only ? { only } : {}) });
    out.usages.push(...r.usages);
    out.costUsd = Math.round((out.costUsd + r.costUsd) * 1e8) / 1e8;
    if (r.trigger) await noteTrigger();
    if (!r.ok) {
      if (held !== null) {
        out.text = held;
        out.unchecked = true;
        out.provider = "deepseek";
        return finish();
      }
      out.error = classifyFailure(r);
      return finish();
    }
    // New chat during the request: its tool calls must not write anything any more.
    if (input.stopped?.()) {
      out.error = { kind: "stopped", message: "Stopped." };
      return finish();
    }
    out.provider = r.provider;
    if (r.provider === "gemini") only = "gemini";
    const turn: AssistantTurn = r.value;
    const calls = last ? [] : turn.toolCalls;
    if (!calls.length) {
      const final = stripMemo(turn.text).trim();
      // The router only sees what goes in, so a word the model itself brought up is caught here. The answer goes to
      // Gemini again, without DeepSeek's text; the conversation stays there like after any other trigger word.
      if (final && r.provider !== "gemini" && (await input.router.triggerWord?.(final))) {
        await noteTrigger();
        held = final;
        only = "gemini";
        continue;
      }
      out.text = final;
      if (turn.reasoning) out.reasoning = turn.reasoning;
      if (!out.text) out.error = { kind: "failed", message: tr("The AI gave no answer.") };
      return finish();
    }
    out.rounds = round + 1;
    messages.push({ role: "assistant", content: turn.text, toolCalls: calls, ...(turn.reasoning ? { reasoning: turn.reasoning } : {}) });
    for (const call of calls) {
      input.onProgress?.({ phase: "tool", tool: call.name });
      const tool = byName.get(call.name);
      const key = `${call.name}:${JSON.stringify(call.args)}`;
      const repeat = tool?.write ? done.get(key) : undefined;
      const res = repeat ?? (await runTool(tool, call, input.toolTimeoutMs ?? TOOL_TIMEOUT_MS));
      if (tool?.write) done.set(key, res);
      if (!repeat) {
        if (res.card) out.cards.push(res.card);
        for (const s of res.sources ?? []) if (!out.sources.some((x) => x.path === s.path)) out.sources.push(s);
        if (res.navigate) out.navigate = res.navigate;
        if (res.renamed) out.renames.push(res.renamed);
      }
      out.toolCalls.push({ name: call.name, args: call.args, result: res.result });
      const content = toolContent(res.result);
      messages.push({ role: "tool", toolCallId: call.id, name: call.name, content });
      await scan(content);
    }
  }
}
