import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { MemoryReplayStore, replayTransport, requestHash } from "../../src/ai/replay";
import { createAiLayer } from "../../src/ai/create";
import { SMOKE_JOB, type SmokeResult } from "../../src/ai/smoke-job";
import { defaultSharedSettings } from "../../src/core/model/settings";
import { FileReplayStore } from "../../scripts/lib/replay-files";
import { json } from "./helpers";

describe("replay transport", () => {
  it("hash ignores headers (keys) and key order of the body", () => {
    const a = requestHash({ url: "u", method: "POST", headers: { k: "1" }, body: '{"a":1,"b":2}' });
    expect(requestHash({ url: "u", method: "POST", headers: { k: "2" }, body: '{"b":2,"a":1}' })).toBe(a);
    expect(requestHash({ url: "u2", method: "POST", headers: {}, body: '{"a":1,"b":2}' })).not.toBe(a);
  });
  it("auto records 200s once, replay never calls out, misses give 599", async () => {
    const store = new MemoryReplayStore();
    let calls = 0;
    const inner = async () => (calls++, json(200, { n: calls }));
    const auto = replayTransport(store, { mode: "auto", inner });
    const req = { url: "https://x", method: "POST" as const, headers: { Authorization: "Bearer secret" }, body: "{}" };
    expect((await auto(req)).text).toBe('{"n":1}');
    expect((await auto(req)).text).toBe('{"n":1}');
    expect(calls).toBe(1);
    expect(JSON.stringify([...store.map.values()])).not.toContain("secret");
    const replay = replayTransport(store, { mode: "replay" });
    expect((await replay({ ...req, body: '{"other":1}' })).status).toBe(599);
  });
});

describe("recorded Gemini smoke job (scripts/ai-smoke.mjs)", () => {
  it("replays through the real router: DeepSeek skipped without key, Gemini result valid", async () => {
    const shared = defaultSharedSettings();
    const events: unknown[] = [];
    const ai = createAiLayer({
      transport: replayTransport(new FileReplayStore(join(__dirname, "../fixtures/ai")), { mode: "replay" }),
      keys: { deepseek: () => null, gemini: () => "replay" },
      settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
      log: (e) => void events.push(e),
    });
    const r = await ai.router.generateJSON<SmokeResult>("smoke", { system: SMOKE_JOB.system, prompt: SMOKE_JOB.prompt, schema: SMOKE_JOB.schema });
    expect(r.ok, r.ok ? "" : r.detail).toBe(true);
    if (!r.ok) return;
    expect([0, 1, 2]).toContain(r.value.score);
    expect(r.value.feedback.length).toBeGreaterThan(5);
    expect(r.attempts[0]).toMatchObject({ provider: "deepseek", outcome: "skipped" });
    expect(events).toEqual([expect.objectContaining({ ev: "ai_usage", provider: "gemini", model: "gemini-3.5-flash", costUsd: expect.any(Number) })]);
  });
});
