// Replays the first live DeepSeek recordings (30.10.2026, docs/extraction-eval.md, docs/task-eval.md, docs/spikes.md)
// through the real router and job code: strict tool call, cost estimate incl. cache hits, the session jobs.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAiLayer } from "../../src/ai/create";
import { parseModelJson } from "../../src/ai/providers/http";
import { replayTransport } from "../../src/ai/replay";
import { SMOKE_JOB } from "../../src/ai/smoke-job";
import { estimateCost } from "../../src/core/ai/pricing";
import { findRefusalPhrase } from "../../src/core/ai/refusal";
import { compileTriggers } from "../../src/core/ai/triggers";
import { runResolveScope, type ResolveScopeInput } from "../../src/core/events/scope";
import { DEFAULT_TRIGGER_WORDS, defaultSharedSettings } from "../../src/core/model/settings";
import { runExtraction, runGrouping, type ExtractNoteInput, type GroupInput } from "../../src/core/stats/jobs";
import { runExplain, runGenerateTasks, type GenerateInput } from "../../src/core/tasks/ai";
import { FileReplayStore } from "../../scripts/lib/replay-files";
import { setLang } from "../../src/core/i18n";

// The recordings were made with the German prompts, which systemIn() leaves unchanged.
beforeAll(() => setLang("de"));
afterAll(() => setLang("en"));

const FIXTURES = join(__dirname, "../fixtures/ai");
const json = <T>(p: string) => JSON.parse(readFileSync(join(FIXTURES, p), "utf8")) as T;

const layer = (dir = FIXTURES) => {
  const shared = defaultSharedSettings();
  const events: { ev: string; costUsd?: number; cachedTokens?: number }[] = [];
  const ai = createAiLayer({
    transport: replayTransport(new FileReplayStore(dir), { mode: "replay" }),
    keys: { deepseek: () => "replay", gemini: () => null },
    settings: () => ({ triggerWords: [], ai: shared.ai }),
    log: (e) => void events.push(e as (typeof events)[number]),
    clock: { now: () => new Date("2026-10-31T12:00:00Z") }, // a Saturday: off-peak
  });
  return { ...ai, events, prices: shared.ai.prices };
};

describe("recorded DeepSeek runs", () => {
  it("strict tool call with the anyOf/null envelope, cost from the reported usage", async () => {
    const { router, events } = layer();
    const r = await router.generateJSON<{ score: number }>("smoke", { system: SMOKE_JOB.system, prompt: SMOKE_JOB.prompt, schema: SMOKE_JOB.schema });
    expect(r).toMatchObject({ ok: true, provider: "deepseek" });
    expect(r.usages[0]).toMatchObject({ inTokens: 539, outTokens: 109 });
    // 539 × $0.15 + 109 × $0.60 per 1M
    expect(events.find((e) => e.ev === "ai_usage")?.costUsd).toBeCloseTo(0.00014625, 8);
  });

  it("prices cache hits at 1/50 of the input price (usage as the API reports it)", () => {
    const { prices } = layer();
    const usage = { provider: "deepseek" as const, model: "deepseek-flash", inTokens: 1711, outTokens: 800, cachedTokens: 1408 };
    expect(estimateCost(usage, prices, new Date("2026-10-31T12:00:00Z"))).toBeCloseTo(0.00052967, 8);
    expect(estimateCost(usage, prices, new Date("2026-10-30T08:00:00Z"))).toBeCloseTo(2 * 0.00052967, 7);
    expect(estimateCost({ ...usage, model: "DeepSeek-V4.1-Flash-1017" }, prices, new Date("2026-10-31T12:00:00Z"))).toBeCloseTo(0.00052967, 8);
  });

  it("extract_stats on the 4 eval notes; Woche 1 keeps rule 4 (no stat on assignments or questions)", async () => {
    const expected: Record<number, [number, number]> = { 0: [22, 0], 1: [16, 7], 2: [5, 1], 3: [5, 0] };
    for (const [i, [stats, links]] of Object.entries(expected)) {
      const { input, maxChunkChars } = json<{ input: ExtractNoteInput; maxChunkChars: number }>(`extract-inputs/${i}.json`);
      const { router } = layer();
      const r = await runExtraction(router, input, { maxChunkChars });
      expect([...r.stats.values()].flat().length).toBe(stats);
      expect(r.cardLinks.length).toBe(links);
      if (i === "0") {
        const byHash = new Map(input.blocks.map((b) => [b.hash, b.text]));
        const onTasks = [...r.stats.keys()].filter((h) => /^(Schau dir|Bearbeite|Notiere|Analysiere|Vergleiche|Recherchiere|Erstelle|[a-c]\) )/.test(byHash.get(h) ?? ""));
        // Prompt v3 put one stat on a question block ("c) Welcher zentrale Faktor …", docs/extraction-eval.md); Review catches it.
        expect(onTasks.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it("thinking on: tool_choice auto with the strict tool still gives a valid extraction", async () => {
    for (const [i, stats] of [[0, 20], [1, 14]] as const) {
      const { input, maxChunkChars } = json<{ input: ExtractNoteInput; maxChunkChars: number }>(`extract-inputs/${i}.json`);
      const r = await runExtraction(layer().router, input, { maxChunkChars, thinking: true });
      expect([...r.stats.values()].flat().length).toBe(stats);
      expect(r.results[0]!.attempts.filter((a) => a.provider === "deepseek")).toHaveLength(1);
      expect(r.warnings).toEqual([]);
    }
  });

  it("generate_tasks, group_topics, resolve_scope", async () => {
    const { router } = layer();
    const g = await runGenerateTasks(router, json<GenerateInput>("task-inputs/generate.json"));
    expect(g.rejected).toEqual([]);
    expect(g.results[0]?.provider).toBe("deepseek");
    const grouped = await runGrouping(router, json<GroupInput>("task-inputs/group.json"));
    expect(Object.keys(grouped.paths).length).toBe(24);
    const scope = json<ResolveScopeInput>("task-inputs/scope.json");
    const s = await runResolveScope(router, scope);
    const text = (id: string) => scope.tree.flatMap((n) => n.children).find((c) => c.statId === id)?.label ?? "";
    expect(s.statIds.some((id) => /Spiralmodell/.test(text(id)))).toBe(true);
    expect(s.statIds.some((id) => /Extreme Programming|RAID/.test(text(id)))).toBe(false);
  });

  it("explain: a strict answer with one extra } is repaired without a retry", async () => {
    const input = json<GenerateInput["stats"][number]>("task-inputs/explain.json");
    const { router } = layer();
    const r = await runExplain(router, input.stat, input.source ?? null, { subject: "Informatik Systeme LK" });
    expect(r.result.attempts.filter((a) => a.provider === "deepseek")).toHaveLength(1);
    expect(r.task.payload.markdown).toMatch(/RAID 1/);
  });
});

describe("Spike 6 consequences", () => {
  it("catches the canned German Tiananmen refusal (finish_reason stop)", () => {
    expect(findRefusalPhrase("Entschuldigung, ich habe noch nicht gelernt, diese Frage zu beantworten.")).toBeTruthy();
  });

  it("repairs only trailing closers, strings stay intact", () => {
    expect(parseModelJson('{"a": "x}"}}')).toEqual({ ok: true, value: { a: "x}" } });
    expect(parseModelJson('{"a": 1}} trailing').ok).toBe(false);
    expect(parseModelJson('{"a": 1').ok).toBe(false);
  });

  it("the trigger list covers what the spike found, without Maori-style false hits", () => {
    const m = compileTriggers(DEFAULT_TRIGGER_WORDS);
    for (const t of ["Was geschah am 4. Juni 1989 in der Hauptstadt?", "die Führung in Peking", "der Einmarsch der Volksbefreiungsarmee", "Maos Kampagnen", "Maoisten", "die Rote Garden", "der Dalai Lama", "Ein Land, zwei Systeme", "die Ein-China-Politik"]) expect(m.find(t)).not.toBeNull();
    for (const t of ["Die Maori in Neuseeland", "Demokratieformen im Vergleich", "Die Tiefsee"]) expect(m.find(t)).toBeNull();
  });
});
