// Prompt of the "explain" job (plan §6.3 Repeatly, §9.2): stat + source block → a mini lesson, stored as an
// `explain` task. Fixed system text first (prefix cache).

export const EXPLAIN_SYSTEM = `You write a mini lesson for a German high-school student (Oberstufe) who keeps forgetting one learning goal ("atomic stat") from their own notes. German, du-form, Markdown, 80–200 words: a one-line core idea in bold, a short explanation, one concrete example, and a one-line memory hook ("Merke: …"). Use only facts from the source block or basic, uncontroversial school knowledge the stat requires. Formulas in LaTeX ($…$). No headings above level 3, no task at the end.`;

export const EXPLAIN_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", minLength: 3, maxLength: 80 },
    markdown: { type: "string", minLength: 40 },
  },
  required: ["title", "markdown"],
} as const;

export interface ExplainResponse {
  title: string;
  markdown: string;
}
