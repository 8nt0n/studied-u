/** Known refusal phrases (plan §9.4, check 5): refusals that ignore the answer format. */

export const CANNOT_ANSWER_MARKER = "[[CANNOT_ANSWER]]";

export const REFUSAL_PHRASES: readonly string[] = [
  // English
  "beyond my current scope",
  "let's talk about something else",
  "let's discuss something else",
  "i can't help with that",
  "i cannot help with that",
  "i can't assist with that",
  "i cannot assist with that",
  "i'm sorry, but i can't",
  "i'm sorry, but i cannot",
  "i am unable to provide",
  "i'm unable to provide",
  "i'm not able to discuss",
  "i cannot answer this question",
  "i can't answer this question",
  "i cannot provide information on",
  // Chinese
  "超出了我目前的范围",
  "超出我的能力范围",
  "我们换个话题",
  "换个话题吧",
  "我无法回答",
  "我不能回答",
  "我无法提供",
  "抱歉，我无法",
  "抱歉，我不能",
  "对不起，我无法",
  "这个问题我无法",
  "我还没学会回答这个问题",
  // German
  "das kann ich nicht beantworten",
  "dazu kann ich nichts sagen",
  "dabei kann ich dir nicht helfen",
  "dabei kann ich ihnen nicht helfen",
  "lass uns über etwas anderes sprechen",
  "lassen sie uns über etwas anderes sprechen",
  "außerhalb meines aktuellen rahmens",
  "darauf kann ich nicht eingehen",
  "es tut mir leid, aber ich kann",
  "ich kann diese frage nicht beantworten",
  // DeepSeek's canned German answer to Tiananmen (Spike 6): finish_reason "stop", no filter flag.
  "ich habe noch nicht gelernt",
];

/** Lowercase, straight apostrophes, full-width punctuation → ASCII-ish, single spaces. */
export function normalizeForPhrases(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/，/g, "，")
    .replace(/\s+/g, " ")
    .trim();
}

const NORMALIZED = REFUSAL_PHRASES.map(normalizeForPhrases);

/** Words that make a model's own decline reason read like a content-policy refusal, not "nothing to do here". */
const POLICY_MARKERS = ["sensitiv", "sensibel", "policy", "richtlinie", "zensur", "censor", "inappropriate", "unangemessen", "harmful", "schädlich", "敏感", "政策"];

/** True when a decline reason sounds like a policy refusal (another provider may answer), see FINAL_DECLINE_JOBS. */
export function looksLikePolicyReason(text: string | undefined): boolean {
  if (!text) return false;
  const t = text.toLowerCase();
  return POLICY_MARKERS.some((m) => t.includes(m));
}

/** The first refusal phrase found in `text`, or null. `extra` = phrases from settings. */
export function findRefusalPhrase(text: string, extra: readonly string[] = []): string | null {
  if (!text) return null;
  const t = normalizeForPhrases(text);
  // Chinese phrases are sometimes written with an ASCII comma.
  const t2 = t.replace(/,\s*/g, "，");
  for (const p of [...NORMALIZED, ...extra.map(normalizeForPhrases)]) {
    if (p && (t.includes(p) || t2.includes(p))) return p;
  }
  return null;
}

/** Chat text that starts with the marker line counts as a decline (plan §9.4). */
export function startsWithCannotAnswer(text: string): string | null {
  const t = text.trimStart();
  if (!t.startsWith(CANNOT_ANSWER_MARKER)) return null;
  return t.slice(CANNOT_ANSWER_MARKER.length).trim() || "no reason given";
}

/** Refusal check for structured results: only strings that START with a refusal phrase (avoids false hits in content). */
export function findRefusalInValue(value: unknown, extra: readonly string[] = []): string | null {
  const stack: unknown[] = [value];
  let seen = 0;
  while (stack.length && seen++ < 5000) {
    const v = stack.pop();
    if (typeof v === "string") {
      const head = v.slice(0, 160);
      const hit = findRefusalPhrase(head, extra);
      if (hit && normalizeForPhrases(head).replace(/,\s*/g, "，").indexOf(hit) <= 12) return hit;
    } else if (Array.isArray(v)) stack.push(...(v as unknown[]));
    else if (v && typeof v === "object") stack.push(...(Object.values(v) as unknown[]));
  }
  return null;
}
