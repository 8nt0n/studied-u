// Prompt of the "Wrap-Up focus" job (plan §6.5, §9.2): the whole journal entry + the topic tree → the stats the Dailys
// of the next week should lean on. Temp ids s1, s2 … as in resolve-scope.ts, fixed system text first (prefix cache).

export const WRAPUP_FOCUS_SYSTEM = `You pick the learning goals ("atomic stats") a German high-school student wants to focus on next week. You get the student's weekly journal (informal German: how the week went, weak spots, what the Dailys should focus on, mood, sleep and stress from 1 to 5) and the topic tree of their subjects; every learning goal has a temp id like "s3". The focus answer decides; without one, use the weak spots, then how the week went. Mood, sleep and stress are context only. Pick the goals the journal means: a named topic includes the goals below it, a named subject without a topic means its core topics. Pick at most 30 goals, the most relevant first. If the journal names nothing in the tree, return an empty list. Answer only with temp ids from the tree.

"statIds": the chosen temp ids. "label": 1 to 3 words naming the focus, in the student's language, for a timeline row.`;

export const WRAPUP_FOCUS_SCHEMA = {
  type: "object",
  properties: {
    statIds: { type: "array", items: { type: "string" } },
    label: { type: "string" },
  },
  required: ["statIds", "label"],
} as const;

export interface WrapupFocusResponse {
  statIds: string[];
  label: string;
}
