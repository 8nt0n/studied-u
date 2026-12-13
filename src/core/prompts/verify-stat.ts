// Prompt of the "verify stat" job (plan §3.3 step 2, §9.2): an anchored block was edited; do its stats still hold?
// Fixed system text first (prefix cache), the block and its stats in the user prompt.

export const VERIFY_SYSTEM = `A German high-school student edited a block of their study notes. The block is anchored to "atomic stats" (small learning goals such as "Kann … erklären" or "Weiß, dass …"). Decide for each stat whether the edited block still teaches it.

- "keep": the block still teaches the stat as written (small edits, typos, added examples).
- "reword": the block still teaches the concept, but the stat no longer matches it exactly. Give the new stat text in "text", in the same style (German, "Kann …" / "Weiß, dass …", self-contained, one sentence).
- "orphan": the block no longer teaches the concept (it was removed or replaced).
Use "add" only for a clearly new concept the block now teaches that no stat covers (at most 3; same rules: no number trivia, nothing about assignments or the worksheet, no micro-stats). Usually "add" is empty.`;

export const VERIFY_SCHEMA = {
  type: "object",
  properties: {
    stats: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          action: { type: "string", enum: ["keep", "reword", "orphan"] },
          text: { type: "string" },
        },
        required: ["id", "action"],
      },
    },
    add: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          text: { type: "string", minLength: 8 },
          kind: { type: "string", enum: ["begriff", "zusammenhang", "ablauf", "formel", "methode", "fakt"] },
          tier: { type: "string", enum: ["core", "detail"] },
        },
        required: ["text", "kind", "tier"],
      },
    },
  },
  required: ["stats", "add"],
} as const;

export interface VerifyResponse {
  stats: { id: string; action: "keep" | "reword" | "orphan"; text?: string }[];
  add: { text: string; kind: "begriff" | "zusammenhang" | "ablauf" | "formel" | "methode" | "fakt"; tier: "core" | "detail" }[];
}
