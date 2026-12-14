// The Wrap-Up focus job (plan §6.5): the whole journal entry + the topic tree → stat ids (router job "wrapup_focus").

import type { AIRouter, RoutedResult } from "../ai/router";
import { scopeTreeLines, type ScopeNode } from "../events/scope";
import { WRAPUP_FOCUS_SCHEMA, WRAPUP_FOCUS_SYSTEM, type WrapupFocusResponse } from "../prompts/wrapup-focus";
import { AiJobError } from "../stats/jobs";
import type { JournalAnswers } from "./journal";
import { answerLang, systemIn } from "../i18n/ai";

export const WRAPUP_FOCUS_MAX_STATS = 30;

/** Is there any written answer the job could work from? */
export function hasJournalText(a: Pick<JournalAnswers, "howWas" | "weakSpots" | "focusText">): boolean {
  return [a.howWas, a.weakSpots, a.focusText].some((t) => t.trim() !== "");
}

export function buildFocusPrompt(journal: JournalAnswers, tree: readonly ScopeNode[]): { prompt: string; ids: Map<string, string> } {
  const { lines, ids } = scopeTreeLines(tree);
  const rating = (name: string, n: number | null) => (n === null ? [] : [`${name}: ${n} of 5`]);
  const prompt = [
    "How the week went:",
    journal.howWas.trim(),
    "",
    "Weak spots:",
    journal.weakSpots.trim(),
    "",
    "What the Dailys should focus on:",
    journal.focusText.trim(),
    "",
    ...rating("Mood", journal.mood),
    ...rating("Sleep", journal.sleep),
    ...rating("Stress", journal.stress),
    "",
    "Topic tree with learning goals:",
    ...lines,
  ];
  return { prompt: prompt.join("\n"), ids };
}

/** Short label from the answer when the model gave none. */
export function fallbackFocusLabel(answer: string): string {
  const t = answer.replace(/\s+/g, " ").trim();
  return t.length > 24 ? `${t.slice(0, 23).trimEnd()}…` : t || "Focus";
}

/** Returns the chosen stat ids in the model's order (unknown temp ids dropped, capped). Throws AiJobError on failure. */
export async function runWrapupFocus(
  router: Pick<AIRouter, "generateJSON">,
  input: { journal: JournalAnswers; tree: readonly ScopeNode[] },
): Promise<{ statIds: string[]; label: string; result: RoutedResult<WrapupFocusResponse> }> {
  const { prompt, ids } = buildFocusPrompt(input.journal, input.tree);
  const r = await router.generateJSON<WrapupFocusResponse>("wrapup_focus", { system: systemIn(WRAPUP_FOCUS_SYSTEM, answerLang()), prompt, schema: WRAPUP_FOCUS_SCHEMA });
  if (!r.ok) throw new AiJobError("wrapup_focus", r);
  const statIds = [...new Set(r.value.statIds.map((t) => ids.get(t.trim())).filter((id): id is string => !!id))].slice(0, WRAPUP_FOCUS_MAX_STATS);
  return { statIds, label: r.value.label.trim() || fallbackFocusLabel(input.journal.focusText || input.journal.weakSpots), result: r };
}
