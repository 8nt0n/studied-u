// Replays the recorded generate_tasks answer (Gemini, 25.10.2026, scripts/task-eval.mjs) through the real router and
// job code. grade_answer only got 429s from Gemini that day; its recording is DeepSeek, 30.10.2026 (docs/task-eval.md).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAiLayer } from "../../src/ai/create";
import { replayTransport } from "../../src/ai/replay";
import { defaultSharedSettings } from "../../src/core/model/settings";
import type { TaskPayloads } from "../../src/core/model/task";
import { gradeShort, runGenerateTasks, type GenerateInput } from "../../src/core/tasks/ai";
import { FileReplayStore } from "../../scripts/lib/replay-files";
import { setLang } from "../../src/core/i18n";

// The recordings were made with the German prompts, which systemIn() leaves unchanged.
beforeAll(() => setLang("de"));
afterAll(() => setLang("en"));

const FIXTURES = join(__dirname, "../fixtures/ai");
const input = JSON.parse(readFileSync(join(FIXTURES, "task-inputs/generate.json"), "utf8")) as GenerateInput;
const grade = JSON.parse(readFileSync(join(FIXTURES, "task-inputs/grade.json"), "utf8")) as { payload: TaskPayloads["short"]; answer: string };

const router = (provider: "deepseek" | "gemini" = "gemini") => {
  const shared = defaultSharedSettings();
  return createAiLayer({
    transport: replayTransport(new FileReplayStore(FIXTURES), { mode: "replay" }),
    keys: { deepseek: () => (provider === "deepseek" ? "replay" : null), gemini: () => (provider === "gemini" ? "replay" : null) },
    settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
  }).router;
};

describe("recorded task generation (scripts/task-eval.mjs)", () => {
  it("replays generate_tasks for 2 RAID stats: valid tasks on every level, nothing rejected", async () => {
    const r = await runGenerateTasks(router(), input);
    expect(r.rejected).toEqual([]);
    for (const s of input.stats) {
      const mine = r.tasks.filter((t) => t.statIds.includes(s.stat.id));
      expect(new Set(mine.map((t) => t.level))).toEqual(new Set([0, 1, 2]));
    }
    for (const t of r.tasks) expect(t.source).toBe("ai");
  });

  const hasGrade = existsSync(join(FIXTURES, "task-inputs/grade.recorded"));
  it.skipIf(!hasGrade)("replays grade_answer: the partly wrong answer gets partial credit", async () => {
    const g = await gradeShort(router("deepseek"), grade.payload, grade.answer);
    expect(g.ok).toBe(true);
    if (g.ok) {
      expect(g.score).toBeGreaterThan(0.3);
      expect(g.score).toBeLessThan(1);
      expect(g.points.find((p) => /Mindestens 3/.test(p.rubric))?.verdict).toBe("missing");
    }
  });
});
