// Prompt of the "resolve scope" job (plan §6.2, §9.2): exam description + the subject's topic tree → the stats the
// exam covers. Fixed system text first (prefix cache); the tree uses temp ids s1, s2 … (core/events/scope.ts).

export const RESOLVE_SCOPE_SYSTEM = `You decide which learning goals ("atomic stats") a German high-school exam covers. You get the exam's title, date, subject, the student's own description of what will be asked (informal German, may name chapters, topics, pages or examples) and the subject's topic tree; every learning goal has a temp id like "s3". Pick every goal the description includes: a named chapter or topic includes all goals below it, examples ("z.B. …", "und so", "usw.") stand for their whole topic, including the parts of it the description does not name (Vorgehensmodelle, "also A, B und so" = every model below Vorgehensmodelle). Only an explicit exclusion removes something. Leave out goals the description excludes or that clearly belong to other topics. If the description is empty or says nothing specific, pick the goals of the topics the title names. Answer only with temp ids from the tree.

"statIds": the chosen temp ids. "note": one short German sentence on what you included (no ids).`;

export const RESOLVE_SCOPE_SCHEMA = {
  type: "object",
  properties: {
    statIds: { type: "array", items: { type: "string" } },
    note: { type: "string" },
  },
  required: ["statIds", "note"],
} as const;

export interface ResolveScopeResponse {
  statIds: string[];
  note: string;
}
