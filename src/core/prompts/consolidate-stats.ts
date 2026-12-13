// Prompt of the "consolidate stats" job: a second pass over one note's proposed stats. DeepSeek extracts too many stats and
// marks nearly all as core, and wording rules in the extraction prompt did not change that (docs/extraction-eval.md). The
// model does better on a finished list than while reading the note. The system text is fixed (prefix cache); changing it
// invalidates the recorded fixtures (re-record with `node scripts/extract-eval.mjs`).

import { EXTRACT_STAT_KINDS } from "./extract-stats";

export const CONSOLIDATE_PROMPT_VERSION = 2;

export const CONSOLIDATE_SYSTEM = `You clean up a list of "atomic stats" (small learning goals) that were proposed for one note of a German high-school student. The list is too long and too much of it is marked core. Return a shorter list.

The student's Daily session reviews core stats only, for 18 months, so every core stat is a daily cost. Detail stats are only used when preparing for an exam, so a detail stat costs nothing day to day.

You get: the note's name, existing stats (already accepted, do not repeat them), the limits for this note, and the proposed stats [p1], [p2], … with kind, tier, the block they came from, and the flashcards that test them.

Rules:
1. Merge an idea with its own pitfall, limit, formula or property when they are one thing to learn: "RAID 0 als Striping erklären" + "Weiß, dass RAID 0 keine Redundanz bietet" become one stat about RAID 0. Several stats about the same model, method or term (its structure, steps, rules, its main role) are normally one stat; a second stat stays only for its pros and cons or for a comparison the note teaches as such. A formula joins the idea it belongs to, not the formula of another idea. Do the same for the parts of one definition and for members of one list that were split apart.
2. A merged stat must still name what it absorbed, so a test question can come from it: write "Kann RAID 1 als Spiegelung erklären und nennen, warum es nicht vor Viren schützt", not "Kann RAID 1 erklären". A pitfall (⚠️, "Achtung", "aber nicht") must never disappear; it stays named in a merged stat or stays a stat of its own.
3. A stat that a stronger stat already covers goes into that stat's "from" without new wording, also when it says the same thing in other words.
4. Never merge different concepts just to reach the limit. Two terms that are each worth a test question stay two stats. A stat that only repeats an exercise or a question of the worksheet is dropped if nothing else needs it: leave its id out.
5. Every other proposed id must appear in the "from" of exactly one stat. "anchor" is the id from "from" whose block best states the concept (a definition or explanation, not an example).
6. Text: German, one sentence, under 20 words, starting with "Kann" or "Weiß, dass". Self-contained; name the concept, do not write the answer. No colon lists. Keep a proposed text unchanged if it is not merged.
7. Tier: core = one of the few ideas from which the student could rebuild the note: a central term, the main model, the main mechanism, something a flashcard asks for. Detail = single properties, lists, comparisons of things already known, formulas and numbers for one case, side remarks. If a note teaches several models, methods or terms of equal rank side by side, each of them gets its core stat before anything else does, as far as the limit allows; an introduction or motivation is not one of them. Respect the core limit: most stats of a note are detail.
8. Put the stats in order of importance, most important first.`;

/** Schema of the job's result (the router wraps it in the envelope). */
export const CONSOLIDATE_SCHEMA = {
  type: "object",
  properties: {
    stats: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string", minLength: 8 },
          kind: { type: "string", enum: [...EXTRACT_STAT_KINDS] },
          tier: { type: "string", enum: ["core", "detail"] },
          from: { type: "array", items: { type: "string" }, minItems: 1 },
          anchor: { type: "string" },
        },
        required: ["text", "kind", "tier", "from", "anchor"],
      },
    },
  },
  required: ["stats"],
} as const;

export interface ConsolidateResponse {
  stats: { text: string; kind: (typeof EXTRACT_STAT_KINDS)[number]; tier: "core" | "detail"; from: string[]; anchor: string }[];
}
