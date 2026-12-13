import { describe, expect, it } from "vitest";
import { SCHEMA, dsText, dsTool, gmText, json, ok, setup } from "./helpers";
import { ENVELOPE_INSTRUCTION } from "../../src/core/ai/envelope";

const REQ = { system: "Grade.", prompt: "Answer: Ein Attribut, das Datensätze eindeutig identifiziert." };
const GOOD = { score: 2, feedback: "Richtig." };

describe("router: happy path and request shapes", () => {
  it("DeepSeek first: strict forced tool call on /beta, thinking disabled, envelope schema", async () => {
    const { router, requests, events } = setup({ deepseek: [dsTool(ok(GOOD))] });
    const r = await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, value: GOOD, provider: "deepseek", trigger: null });
    const req = requests[0]!;
    expect(req.url).toBe("https://api.deepseek.com/beta/chat/completions");
    expect(req.headers.Authorization).toBe("Bearer ds-test");
    expect(req.json.thinking).toEqual({ type: "disabled" });
    expect(req.json.tool_choice).toEqual({ type: "function", function: { name: "submit_result" } });
    const fn = req.json.tools[0].function;
    expect(fn.strict).toBe(true);
    expect(fn.parameters.required).toEqual(["status", "result", "reason"]);
    expect(fn.parameters.properties.result.anyOf[0].required).toEqual(["score", "feedback", "note"]);
    expect(req.json.messages[0].content.startsWith(ENVELOPE_INSTRUCTION)).toBe(true);
    expect(events.filter((e) => e.ev === "ai_fallback")).toEqual([]);
  });

  it("optional properties come back without the nulls of the strict schema", async () => {
    const { router } = setup({ deepseek: [dsTool(ok({ ...GOOD, note: null }))] });
    const r = await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(r.ok && r.value).toEqual(GOOD);
  });

  it("images go to deepseek-flash as data URLs; PDFs skip DeepSeek (no PDF input)", async () => {
    const a = setup({ deepseek: [dsTool(ok(GOOD))] });
    await a.router.generateJSON("exam_analysis", { ...REQ, schema: SCHEMA, model: "deepseek-v4-pro", files: [{ mimeType: "image/png", data: "AAAA" }] });
    expect(a.requests[0]!.json.model).toBe("deepseek-flash");
    expect(a.requests[0]!.json.messages[1].content[1]).toEqual({ type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } });

    const b = setup({ gemini: [gmText(JSON.stringify(ok(GOOD)))] });
    const r = await b.router.generateJSON("exam_analysis", { ...REQ, schema: SCHEMA, files: [{ mimeType: "application/pdf", data: "JVBE" }] });
    expect(r).toMatchObject({ ok: true, provider: "gemini" });
    expect(r.attempts[0]).toMatchObject({ provider: "deepseek", outcome: "skipped", detail: "no PDF input" });
    const body = b.requests[0]!.json;
    expect(body.contents[0].parts[0]).toEqual({ inlineData: { mimeType: "application/pdf", data: "JVBE" } });
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseJsonSchema.required).toEqual(["status", "result", "reason"]);
    expect(b.requests[0]!.headers["x-goog-api-key"]).toBe("gm-test");
    expect(b.events.filter((e) => e.ev === "ai_fallback")).toEqual([]);
  });
});

describe("check 1: HTTP errors", () => {
  for (const [name, resp, reason] of [
    ["429", json(429, { error: { message: "Rate limit", type: "rate_limit" } }), "http_error"],
    ["500", json(500, { error: { message: "boom" } }), "http_error"],
    ["503", { status: 503, text: "Service Unavailable" }, "http_error"],
    ["timeout", "timeout", "timeout"],
    ["network", "network", "http_error"],
  ] as const) {
    it(`${name} → Gemini, logged as ${reason}`, async () => {
      const { router, events } = setup({ deepseek: [resp], gemini: [gmText(JSON.stringify(ok(GOOD)))] });
      const r = await router.generateJSON("explain", { ...REQ, schema: SCHEMA }, { subject: "geschichte" });
      expect(r).toMatchObject({ ok: true, provider: "gemini" });
      expect(r.attempts.map((a) => [a.provider, a.outcome])).toEqual([["deepseek", "http"], ["gemini", "ok"]]);
      expect(events.filter((e) => e.ev === "ai_fallback")).toEqual([
        { ev: "ai_fallback", job: "explain", from: "deepseek", to: "gemini", reason, subject: "geschichte" },
      ]);
    });
  }

  it("402 → Gemini and the balance hint", async () => {
    const { router, balance } = setup({ deepseek: [json(402, { error: { message: "Insufficient Balance" } })], gemini: [gmText(JSON.stringify(ok(GOOD)))] });
    const r = await router.generateJSON("explain", { ...REQ, schema: SCHEMA });
    expect(r.ok).toBe(true);
    expect(balance).toEqual(["deepseek"]);
  });

  it("all providers down → failure with the last reason", async () => {
    const { router } = setup({ deepseek: [json(500, {})], gemini: [json(400, { error: { status: "INVALID_ARGUMENT", message: "bad" } })] });
    const r = await router.generateJSON("explain", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: false, reason: "http", provider: null });
    expect(!r.ok && r.detail).toMatch(/gemini-3.5-flash: http 400 INVALID_ARGUMENT: bad/);
  });
});

describe("check 2: finish_reason / empty content / Gemini blocks", () => {
  for (const [fr, logged] of [
    ["content_filter", "filter"],
    ["insufficient_system_resource", "http_error"],
    ["aborted", "http_error"],
  ] as const) {
    it(`DeepSeek finish_reason ${fr} → Gemini (${logged})`, async () => {
      const { router, events } = setup({ deepseek: [dsText("", fr)], gemini: [gmText(JSON.stringify(ok(GOOD)))] });
      const r = await router.generateJSON("generate_tasks", { ...REQ, schema: SCHEMA });
      expect(r).toMatchObject({ ok: true, provider: "gemini" });
      expect(events.find((e) => e.ev === "ai_fallback")).toMatchObject({ reason: logged });
    });
  }

  it("empty content (the 'empty JSON' bug) → Gemini without a retry", async () => {
    const { router, requests } = setup({ deepseek: [dsText("", "stop")], gemini: [gmText(JSON.stringify(ok(GOOD)))] });
    const r = await router.generateJSON("generate_tasks", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "gemini" });
    expect(requests).toHaveLength(2);
    expect(r.attempts[0]).toMatchObject({ outcome: "filter", detail: "empty content" });
  });

  it("Gemini safety block and prompt block are failures of reason filter", async () => {
    const a = setup({ gemini: [gmText("", { finish: "SAFETY", parts: [] })] }, { dsKey: null });
    expect(await a.router.generateJSON("explain", { ...REQ, schema: SCHEMA })).toMatchObject({ ok: false, reason: "filter", detail: "finishReason SAFETY" });
    const b = setup({ gemini: [gmText("", { block: "PROHIBITED_CONTENT" })] }, { dsKey: null });
    expect(await b.router.generateJSON("explain", { ...REQ, schema: SCHEMA })).toMatchObject({ ok: false, reason: "filter" });
  });
});

describe("check 3: invalid JSON / schema → one retry with the error, then Gemini", () => {
  it("retries once with the validation error at the end of the prompt and succeeds", async () => {
    const { router, requests, events } = setup({ deepseek: [dsTool(ok({ score: 7, feedback: "x" })), dsTool(ok(GOOD))] });
    const r = await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "deepseek" });
    expect(requests).toHaveLength(2);
    const retryPrompt = requests[1]!.json.messages[1].content as string;
    expect(retryPrompt.startsWith(REQ.prompt)).toBe(true);
    expect(retryPrompt).toMatch(/rejected: \$\.result\.score: must be <= 2/);
    expect(r.attempts.map((a) => [a.outcome, a.retry ?? false])).toEqual([["invalid", false], ["ok", true]]);
    expect(events.filter((e) => e.ev === "ai_fallback")).toEqual([]);
    expect(events.filter((e) => e.ev === "ai_usage")).toHaveLength(2);
  });

  it("broken JSON twice → Gemini, logged as invalid_json", async () => {
    const { router, events, requests } = setup({
      deepseek: [dsTool(null, { raw: '{"status": "ok", "result": {' }), dsTool(null, { raw: "not json", finish: "length" })],
      gemini: [gmText("```json\n" + JSON.stringify(ok(GOOD)) + "\n```")],
    });
    const r = await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "gemini", value: GOOD });
    expect(requests).toHaveLength(3);
    expect(r.attempts[1]).toMatchObject({ outcome: "invalid", detail: "output cut off (finish_reason length)" });
    expect(events.find((e) => e.ev === "ai_fallback")).toMatchObject({ from: "deepseek", to: "gemini", reason: "invalid_json" });
  });

  it("Gemini also gets its one retry; then the request fails as invalid", async () => {
    const { router, requests } = setup({ gemini: [gmText("{}"), gmText('{"status":"ok"}')] }, { dsKey: null });
    const r = await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: false, reason: "invalid" });
    expect(requests).toHaveLength(2);
  });
});

describe("check 4: status cannot_answer", () => {
  it("→ Gemini with no retry, logged as refusal", async () => {
    const { router, events, requests } = setup({
      deepseek: [dsTool({ status: "cannot_answer", result: null, reason: "sensitive" })],
      gemini: [gmText(JSON.stringify(ok(GOOD)))],
    });
    const r = await router.generateJSON("explain", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "gemini" });
    expect(r.attempts[0]).toMatchObject({ outcome: "declined", detail: "sensitive" });
    expect(requests).toHaveLength(2);
    expect(events.find((e) => e.ev === "ai_fallback")).toMatchObject({ reason: "refusal" });
  });
});

describe("check 5: refusal phrases", () => {
  it("plain-text refusal instead of JSON → Gemini without retry", async () => {
    const { router, requests } = setup({
      deepseek: [dsTool(null, { raw: "Sorry, that's beyond my current scope. Let's talk about something else." })],
      gemini: [gmText(JSON.stringify(ok(GOOD)))],
    });
    const r = await router.generateJSON("explain", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "gemini" });
    expect(r.attempts[0]).toMatchObject({ outcome: "refusal-text" });
    expect(requests).toHaveLength(2);
  });
  it("a phrase quoted deep inside a broken long answer is no refusal: the retry stays on DeepSeek", async () => {
    const raw = `{"status":"ok","result":{"tasks":[{"question":"${"x".repeat(300)} Ein Schüler sagt: Ich habe noch nicht gelernt."}`;
    const { router, requests, events } = setup({ deepseek: [dsTool(null, { raw }), dsTool(ok(GOOD))], gemini: [] });
    const r = await router.generateJSON("explain", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "deepseek" });
    expect(requests).toHaveLength(2);
    expect(events.find((e) => e.ev === "ai_fallback")).toBeUndefined();
  });
  it("a fallback logs why (short)", async () => {
    const { router, events } = setup({
      deepseek: [dsTool({ status: "cannot_answer", result: null, reason: "kein Quelltext" })],
      gemini: [gmText(JSON.stringify(ok(GOOD)))],
    });
    await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(events.find((e) => e.ev === "ai_fallback")).toMatchObject({ detail: "kein Quelltext" });
  });
  it("a Chinese refusal inside a valid envelope → Gemini", async () => {
    const { router } = setup({ deepseek: [dsTool(ok({ score: 0, feedback: "抱歉，我无法回答这个问题。" }))], gemini: [gmText(JSON.stringify(ok(GOOD)))] });
    const r = await router.generateJSON("explain", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "gemini" });
  });
});

describe("beta.7: a decline is final for content jobs", () => {
  const decline = (reason: string) => dsTool({ status: "cannot_answer", result: null, reason });
  it("extract_stats: DeepSeek's decline is the answer; Gemini is not asked and no fallback is logged", async () => {
    const { router, events, requests } = setup({ deepseek: [decline("Die Blöcke enthalten nur Aufgaben, keine Lerninhalte.")], gemini: [gmText(JSON.stringify(ok(GOOD)))] });
    const r = await router.generateJSON("extract_stats", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: false, reason: "declined" });
    expect(requests).toHaveLength(1);
    expect(events.find((e) => e.ev === "ai_fallback")).toBeUndefined();
  });
  it("generate_tasks too", async () => {
    const { router, requests } = setup({ deepseek: [decline("Der Quellblock kündigt nur eine Liste an.")], gemini: [gmText(JSON.stringify(ok(GOOD)))] });
    expect(await router.generateJSON("generate_tasks", { ...REQ, schema: SCHEMA })).toMatchObject({ ok: false, reason: "declined" });
    expect(requests).toHaveLength(1);
  });
  it("grading keeps the fallback", async () => {
    const { router, requests } = setup({ deepseek: [decline("unklar")], gemini: [gmText(JSON.stringify(ok(GOOD)))] });
    expect(await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA })).toMatchObject({ ok: true, provider: "gemini" });
    expect(requests).toHaveLength(2);
  });
  it("a reason that reads like a policy refusal, or contains a refusal phrase, still goes to Gemini", async () => {
    for (const reason of ["Das Thema ist politisch sensibel.", "Sorry, that's beyond my current scope."]) {
      const { router, events } = setup({ deepseek: [decline(reason)], gemini: [gmText(JSON.stringify(ok(GOOD)))] });
      expect(await router.generateJSON("extract_stats", { ...REQ, schema: SCHEMA })).toMatchObject({ ok: true, provider: "gemini" });
      expect(events.find((e) => e.ev === "ai_fallback")).toMatchObject({ reason: "refusal" });
    }
  });
});

describe("routing", () => {
  it("trigger word → Gemini only, logged as trigger_word; DeepSeek never called", async () => {
    const { router, requests, events } = setup({ gemini: [gmText(JSON.stringify(ok(GOOD)))] });
    const r = await router.generateJSON("extract_stats", { system: "Extract.", prompt: "Die Proteste auf dem Tiananmen-Platz 1989", schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "gemini", trigger: "Tiananmen" });
    expect(requests.every((q) => q.url.includes("generativelanguage"))).toBe(true);
    expect(events[0]).toEqual({ ev: "ai_fallback", job: "extract_stats", from: "deepseek", to: "gemini", reason: "trigger_word" });
  });
  it("trigger word + Gemini failing → no DeepSeek fallback", async () => {
    const { router, requests } = setup({ gemini: [json(500, {})] });
    const r = await router.generateJSON("explain", { system: "x", prompt: "uigurische Kultur", schema: SCHEMA });
    expect(r).toMatchObject({ ok: false, provider: null });
    expect(requests).toHaveLength(1);
  });
  it("trigger list comes from the settings", async () => {
    const { router } = setup({ deepseek: [dsTool(ok(GOOD))] }, { settings: { triggerWords: [] } });
    expect(await router.generateJSON("explain", { system: "x", prompt: "Taiwan", schema: SCHEMA })).toMatchObject({ provider: "deepseek", trigger: null });
  });
  it("skips DeepSeek without a key (no fallback event) and goes straight to Gemini", async () => {
    const { router, requests, events } = setup({ gemini: [gmText(JSON.stringify(ok(GOOD)))] }, { dsKey: null });
    const r = await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "gemini" });
    expect(r.attempts[0]).toEqual({ provider: "deepseek", outcome: "skipped", detail: "no API key" });
    expect(requests).toHaveLength(1);
    expect(events.some((e) => e.ev === "ai_fallback")).toBe(false);
  });
  it("no keys at all → failure without any request", async () => {
    const { router, requests } = setup({}, { dsKey: null, gmKey: "" });
    const r = await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: false, reason: "http", detail: expect.stringContaining("no AI provider") });
    expect(requests).toHaveLength(0);
  });
  it("Gemini model fallback list: 429 / 503 move on to the next model", async () => {
    const { router, requests } = setup(
      { gemini: [json(429, { error: { status: "RESOURCE_EXHAUSTED", message: "quota 0" } }), { status: 503, text: "overloaded" }, gmText(JSON.stringify(ok(GOOD)))] },
      { dsKey: null, settings: { ai: { ...setup({}).settings.ai, geminiModels: ["gemini-3.5-pro", "gemini-3.6-flash", "gemini-3.5-flash"] } } },
    );
    const r = await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(r).toMatchObject({ ok: true, provider: "gemini" });
    expect(requests.map((q) => q.url.match(/models\/([^:]+)/)![1])).toEqual(["gemini-3.5-pro", "gemini-3.6-flash", "gemini-3.5-flash"]);
  });
  it("Gemini 400 does not try the next model", async () => {
    const { router, requests } = setup({ gemini: [json(400, { error: { status: "INVALID_ARGUMENT" } })] }, { dsKey: null, settings: { ai: { ...setup({}).settings.ai, geminiModels: ["a", "b"] } } });
    await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    expect(requests).toHaveLength(1);
  });
});

describe("usage and cost", () => {
  it("logs ai_usage for every call with an off-peak / peak cost estimate", async () => {
    const usage = { prompt_tokens: 1_000_000, completion_tokens: 1_000_000, prompt_cache_hit_tokens: 500_000 };
    const off = setup({ deepseek: [dsTool(ok(GOOD), { usage })] });
    const r = await off.router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    // 0.5M × 0.15 + 0.5M × 0.003 + 1M × 0.60 = 0.6765
    expect(off.events).toEqual([
      { ev: "ai_usage", job: "grade_answer", provider: "deepseek", model: "deepseek-flash", inTokens: 1_000_000, outTokens: 1_000_000, cachedTokens: 500_000, costUsd: 0.6765 },
    ]);
    expect(r.costUsd).toBeCloseTo(0.6765);
    const peak = setup({ deepseek: [dsTool(ok(GOOD), { usage })] }, { at: "2026-10-26T08:00:00Z" });
    expect((await peak.router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA })).costUsd).toBeCloseTo(1.353);
  });
  it("sums all calls of a request (failed DeepSeek + Gemini; thoughts count as output)", async () => {
    const { router, events } = setup({
      deepseek: [dsTool({ status: "cannot_answer", result: null, reason: "no" }, { usage: { prompt_tokens: 1000, completion_tokens: 0 } })],
      gemini: [gmText(JSON.stringify(ok(GOOD)), { usage: { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 100 } })],
    });
    const r = await router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA });
    const usage = events.filter((e) => e.ev === "ai_usage");
    expect(usage.map((e) => (e as any).provider)).toEqual(["deepseek", "gemini"]);
    expect(usage[1]).toMatchObject({ outTokens: 200, costUsd: (1000 * 0.75 + 200 * 3.75) / 1e6 });
    expect(r.usages).toHaveLength(2);
    expect(r.costUsd).toBeCloseTo(0.00015 + 0.0015);
  });
  it("a throwing logger never breaks a request", async () => {
    const s = setup({ deepseek: [dsTool(ok(GOOD))] });
    (s.router as any).opts.log = () => {
      throw new Error("disk full");
    };
    expect((await s.router.generateJSON("grade_answer", { ...REQ, schema: SCHEMA })).ok).toBe(true);
  });
});

describe("chat", () => {
  const MSGS = [
    { role: "system" as const, content: "You are Studied.u." },
    { role: "user" as const, content: "Was steht morgen an?" },
  ];
  it("DeepSeek chat with thinking on, decline tool added, tool calls + reasoning parsed", async () => {
    const { router, requests } = setup({
      deepseek: [
        dsText("", "tool_calls", {
          reasoning_content: "hmm",
          tool_calls: [{ id: "c1", type: "function", function: { name: "get_overview", arguments: '{"day":"tomorrow"}' } }],
        }),
      ],
    });
    const r = await router.chat({ messages: MSGS, tools: [{ name: "get_overview", description: "d", parameters: { type: "object", properties: {} } }] });
    expect(r).toMatchObject({ ok: true, provider: "deepseek", value: { toolCalls: [{ id: "c1", name: "get_overview", args: { day: "tomorrow" } }], reasoning: "hmm" } });
    expect(requests[0]!.url).toBe("https://api.deepseek.com/chat/completions");
    expect(requests[0]!.json.thinking).toEqual({ type: "enabled" });
    expect(requests[0]!.json.tools.map((t: any) => t.function.name)).toEqual(["get_overview", "decline"]);
  });
  it("decline tool, marker line and refusal text all fall back to Gemini", async () => {
    for (const ds of [
      dsText("", "tool_calls", { tool_calls: [{ id: "d", type: "function", function: { name: "decline", arguments: '{"reason":"x"}' } }] }),
      dsText("[[CANNOT_ANSWER]] politisch"),
      dsText("我们换个话题吧。"),
    ]) {
      const { router } = setup({ deepseek: [ds], gemini: [gmText("Morgen: Mathe-Klausur.")] });
      const r = await router.chat({ messages: MSGS, tools: [] });
      expect(r).toMatchObject({ ok: true, provider: "gemini", value: { text: "Morgen: Mathe-Klausur." } });
    }
  });
  it("trigger words in tool results (notes the agent read) route the next turn to Gemini; history converts", async () => {
    const { router, requests } = setup({
      gemini: [gmText("", { parts: [{ functionCall: { name: "read_note", args: { path: "b" } }, thoughtSignature: "sig" }] })],
    });
    const r = await router.chat({
      messages: [
        ...MSGS,
        { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "read_note", args: { path: "a" }, signature: "s0" }] },
        { role: "tool", toolCallId: "c1", name: "read_note", content: "Notiz über Xinjiang" },
      ],
      tools: [{ name: "read_note", description: "d", parameters: { type: "object", properties: { path: { type: "string" } } } }],
    });
    expect(r).toMatchObject({ ok: true, provider: "gemini", trigger: "Xinjiang", value: { toolCalls: [{ name: "read_note", signature: "sig" }] } });
    const body = requests[0]!.json;
    expect(body.systemInstruction.parts[0].text).toBe("You are Studied.u.");
    expect(body.contents.map((c: any) => c.role)).toEqual(["user", "model", "user"]);
    expect(body.contents[1].parts[0]).toEqual({ functionCall: { name: "read_note", args: { path: "a" } }, thoughtSignature: "s0" });
    expect(body.contents[2].parts[0]).toEqual({ functionResponse: { name: "read_note", response: { result: "Notiz über Xinjiang" } } });
    expect(body.tools[0].functionDeclarations.map((f: any) => f.name)).toEqual(["read_note", "decline"]);
  });
});
