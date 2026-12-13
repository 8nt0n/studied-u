// Prompt of the "group topics" job (plan §3.4, §9.2): one Lernbereich's stats → concept topic paths.
// Fixed system text first (prefix cache), the Lernbereich in the user prompt.

export const GROUP_SYSTEM = `You build the topic tree of one "Lernbereich" (unit) of a German high-school subject. You get atomic stats (learning goals) with ids [s1], [s2], … and the note they come from. Give every stat a topic path of 1 to 3 levels, e.g. ["Vorgehensmodelle", "Spiralmodell"].

- Topics are concepts, not worksheets or notes: never "Woche 1", "Auftrag 2.1", "Arbeitsblatt", "Flashcards", "Sonstiges" unless nothing else fits.
- Use the preferred names when they fit (the student's flashcard decks and topics that already exist); keep their spelling. Otherwise use short German names as in the stats.
- Keep it consistent: the same concept always gets the same path; siblings are on the same level of abstraction.
- Aim for about 3–10 top-level topics per Lernbereich and 2 levels for most stats; use a third level only for big topics.
- Every stat id from the input appears exactly once.`;

export const GROUP_SCHEMA = {
  type: "object",
  properties: {
    stats: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          path: { type: "array", minItems: 1, maxItems: 3, items: { type: "string", minLength: 1 } },
        },
        required: ["id", "path"],
      },
    },
  },
  required: ["stats"],
} as const;

export interface GroupResponse {
  stats: { id: string; path: string[] }[];
}
