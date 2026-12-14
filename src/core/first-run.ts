import { tr } from "./i18n";
// What a brand-new user should do next (Home's "Start here" button). Gone for good once the first stat is accepted.

export type FirstRunStepId = "key" | "main" | "extract" | "review";

export interface FirstRunStep {
  id: FirstRunStepId;
  /** 1-based, of FIRST_RUN_STEPS. */
  number: number;
  label: string;
  route: "settings" | "review";
  params: Record<string, string>;
}

export const FIRST_RUN_STEPS = 4;

export function firstRunStep(state: { stats: number; pendingReview: number; hasKey: boolean; isMain: boolean }): FirstRunStep | null {
  if (state.stats > 0) return null;
  // Proposals can exist without a key (another device extracted them), so they come first.
  if (state.pendingReview > 0 && state.isMain) return { id: "review", number: 4, label: tr("Accept your first stats"), route: "review", params: {} };
  if (!state.hasKey) return { id: "key", number: 1, label: tr("Add an AI key"), route: "settings", params: { section: "ai" } };
  if (!state.isMain) return { id: "main", number: 2, label: tr("Make this the main device"), route: "settings", params: { section: "device" } };
  return { id: "extract", number: 3, label: tr("Extract one subject from your notes"), route: "settings", params: { section: "maintenance" } };
}
