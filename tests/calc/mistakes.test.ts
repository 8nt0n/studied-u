import { describe, expect, it } from "vitest";
import { MISTAKE_SKILLS, MistakeStore, mistakeKey, mistakeProposals } from "../../src/core/calc/mistakes";
import type { LogEvent } from "../../src/core/model/log";
import { buildGradeCalcPrompt } from "../../src/core/prompts/grade-calc";
import { MemoryStorage } from "../../src/core/storage/memory";
import { submitInput } from "../../src/ui/tasks/model";

const answer = (t: string, task: string, mistake?: string): LogEvent =>
  ({ v: 1, t, ev: "answer", session: "s", task, ratings: {}, score: 0.5, ms: 1000, extended: false, ...(mistake ? { mistake } : {}) }) as LogEvent;
const subjectOf = (id: string) => (id.startsWith("m") ? "mathe-lk" : id.startsWith("w") ? "wlr" : null);
const now = new Date("2026-11-28T12:00:00Z");

describe("repeated mistakes", () => {
  it("proposes a category that came up twice in 14 days in one subject", () => {
    const events = [
      answer("2026-11-20T10:00:00Z", "m1", "Vorzeichen"),
      answer("2026-11-27T10:00:00Z", "m2", "Vorzeichen"),
      answer("2026-11-27T11:00:00Z", "m3", "Abschreiben"),
      answer("2026-11-27T12:00:00Z", "w1", "Vorzeichen"),
      // Too old, unknown task, "sonstiges" and answers without a mistake do not count.
      answer("2026-11-10T10:00:00Z", "m4", "Abschreiben"),
      answer("2026-11-27T13:00:00Z", "x1", "Abschreiben"),
      answer("2026-11-26T10:00:00Z", "m5", "sonstiges"),
      answer("2026-11-26T11:00:00Z", "m6", "sonstiges"),
      answer("2026-11-26T12:00:00Z", "m7"),
    ];
    const r = mistakeProposals(events, { now, subjectOf, skills: [] });
    expect(r).toEqual([{ key: "mathe-lk|Vorzeichen", subject: "mathe-lk", category: "Vorzeichen", text: MISTAKE_SKILLS.Vorzeichen, count: 2, last: "2026-11-27T10:00:00Z" }]);
  });

  it("skips a skill the subject already has, and after Not now counts only newer mistakes", () => {
    const events = [answer("2026-11-20T10:00:00Z", "m1", "Vorzeichen"), answer("2026-11-22T10:00:00Z", "m2", "Vorzeichen"), answer("2026-11-27T10:00:00Z", "m3", "Vorzeichen")];
    expect(mistakeProposals(events, { now, subjectOf, skills: [{ subject: "mathe-lk", text: MISTAKE_SKILLS.Vorzeichen! }] })).toEqual([]);
    // Another subject's skill does not count.
    expect(mistakeProposals(events, { now, subjectOf, skills: [{ subject: "wlr", text: MISTAKE_SKILLS.Vorzeichen! }] })).toHaveLength(1);
    const declined = { [mistakeKey("mathe-lk", "Vorzeichen")]: "2026-11-23T00:00:00Z" };
    expect(mistakeProposals(events, { now, subjectOf, skills: [], declined })).toEqual([]);
    expect(mistakeProposals([...events, answer("2026-11-28T09:00:00Z", "m4", "Vorzeichen")], { now, subjectOf, skills: [], declined })[0]!.count).toBe(2);
  });

  it("stores Not now in inbox/mistakes.json", async () => {
    const storage = new MemoryStorage();
    const store = new MistakeStore(storage);
    expect(await store.get()).toEqual({ declined: {} });
    await store.decline("mathe-lk|Vorzeichen", "2026-11-28T12:00:00Z");
    expect((await new MistakeStore(storage).get()).declined).toEqual({ "mathe-lk|Vorzeichen": "2026-11-28T12:00:00Z" });
  });

  it("carries the category from the grade into the runner input, and the grader sees known weak spots", () => {
    expect(submitInput({ score: 0.6, parts: {}, items: [], mistake: "Vorzeichen" })).toMatchObject({ mistake: "Vorzeichen" });
    expect(submitInput({ score: 1, parts: {}, items: [] })).not.toHaveProperty("mistake");
    const p = { question: "q", steps: [{ text: "s" }], final: [{ label: "x", value: 1 }] };
    expect(buildGradeCalcPrompt(p, "x = 1", [], ["Kann Vorzeichen sicher beachten"])).toContain("known weak spots (look for these mistakes especially):\n- Kann Vorzeichen sicher beachten");
    expect(buildGradeCalcPrompt(p, "x = 1", [])).not.toContain("weak spots");
  });
});
