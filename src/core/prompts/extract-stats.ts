// Prompt of the "extract stats" job (plan §3.3, §9.2). The system text is fixed and goes first (after the router's
// envelope instruction), so DeepSeek's prefix cache hits on every note; everything note-specific is in the user
// prompt. Changing this text invalidates the recorded fixtures in tests/fixtures/ai (re-record with
// `node scripts/extract-eval.mjs --live`).

export const EXTRACT_PROMPT_VERSION = 3;

export const EXTRACT_SYSTEM = `You turn a German high-school student's study notes into "atomic stats": small learning goals that can be tested later. You get one note (or one part of a long note) as numbered blocks [b1], [b2], … under their headings, the stats that already exist for this note, and the note's flashcards.

Rules for stats:
1. One stat per concept the student will still need in 18 months (Abitur). Skip everything else. Most blocks get no stat or one stat; never more than 3 per block.
2. Do not split one relationship into micro-stats. A list of properties, steps, levels or pros/cons that belong together is ONE stat (e.g. "Kann die drei Kernmerkmale von Software nennen und erklären"), anchored at the block that introduces or best states it, usually the heading paragraph or the first list item. The single list items then get no stat of their own unless an item is a concept of its own. Warnings, pitfalls and limits (⚠️, "Achtung", "aber nicht") often are a concept of their own (e.g. "Weiß, dass ein Primärschlüssel nicht NULL sein darf").
2b. Anchor a stat at the block that states or explains the concept (definition, rule, explanation), not at an example, a sample calculation or a table of example values.
3. No number trivia: no years, page numbers, percentages, prices, point values (BE), example values or statistics. A number is only part of a stat if it is the concept itself (a formula, a calculation rule).
4. Nothing about the worksheet or the course: assignments and instructions ("Auftrag 2.1: Lies …", "Bearbeite …", "Schau dir das Video an", "Notiere …"), sources and citations, time estimates, grading, organisation, exam hints from the teacher, personal reflections or journal entries, links, file names, notes about how the note was made. Such blocks get no stat, even if they mention a topic.
5. Phrase every stat as an ability in German: "Kann … erklären / nennen / beschreiben / unterscheiden / vergleichen / anwenden / berechnen" or "Weiß, dass …". Make it self-contained: name the concept explicitly; never "dies", "die Tabelle oben", "Auftrag 1", "laut Video". One idea per stat, one sentence, under 15 words; no "… und kann …" chains of two abilities. Name the concept, never spell out the answer: "Kann die Probleme von RAID nennen", not "Kann die Probleme nennen: Ausfallsicherheit, Performance". No colon followed by a list or explanation. No numbers in the stat text unless the number is the concept itself (rule 3).
6. Do not repeat a stat that already exists (listed under "Existing stats") or that you already gave another block. One concept, one stat. Two stats that test the same knowledge in different words are one stat; before you answer, go through your list and merge such pairs. Comparing two things gets its own stat only if the comparison is taught in the note as such. An exercise that applies a concept gets no stat of its own.
7. tier: "core" = a central concept of the subject that is needed until the Abitur; "detail" = a specific fact or example that only matters for the next exam.
8. kind: "begriff" = definition of a term; "zusammenhang" = relationship, comparison, cause and effect, pros and cons; "ablauf" = process or order of steps; "formel" = formula or calculation rule; "methode" = a procedure the student must be able to carry out; "fakt" = a single fact.
9. Only list blocks that get at least one stat, with the block id exactly as given ("b3").

Rules for flashcards:
10. For every flashcard [c1], [c2], … list the stats it tests: new stats as "<block id>.<number>" ("b3.1" = the first stat you gave block b3) or existing stats by their id ("s2"). Usually one, at most three. If a card tests a concept no stat covers, add that stat to the block that teaches it. A card that tests nothing in this note gets an empty list.`;

export const EXTRACT_STAT_KINDS = ["begriff", "zusammenhang", "ablauf", "formel", "methode", "fakt"] as const;

/** Schema of the job's result (the router wraps it in the envelope). */
export const EXTRACT_SCHEMA = {
  type: "object",
  properties: {
    blocks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          stats: {
            type: "array",
            minItems: 1,
            maxItems: 3,
            items: {
              type: "object",
              properties: {
                text: { type: "string", minLength: 8 },
                kind: { type: "string", enum: [...EXTRACT_STAT_KINDS] },
                tier: { type: "string", enum: ["core", "detail"] },
              },
              required: ["text", "kind", "tier"],
            },
          },
        },
        required: ["id", "stats"],
      },
    },
    cards: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          stats: { type: "array", items: { type: "string" } },
        },
        required: ["id", "stats"],
      },
    },
  },
  required: ["blocks", "cards"],
} as const;

export interface ExtractResponse {
  blocks: { id: string; stats: { text: string; kind: (typeof EXTRACT_STAT_KINDS)[number]; tier: "core" | "detail" }[] }[];
  cards: { id: string; stats: string[] }[];
}
