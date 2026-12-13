import { describe, expect, it } from "vitest";
import { stripOptionalNulls, toStrictSchema, validateSchema } from "../../src/core/ai/schema";
import { compileTriggers } from "../../src/core/ai/triggers";
import { findRefusalInValue, findRefusalPhrase, startsWithCannotAnswer } from "../../src/core/ai/refusal";
import { estimateCost, findPrice, isDeepSeekPeak } from "../../src/core/ai/pricing";
import { checkEnvelope, envelopeSchema } from "../../src/core/ai/envelope";
import { DEFAULT_TRIGGER_WORDS, defaultAiSettings, normalizeSharedSettings } from "../../src/core/model/settings";
import { summarizeAiLog } from "../../src/core/ai/summary";

describe("validateSchema", () => {
  const s = {
    type: "object",
    properties: {
      n: { type: "integer", minimum: 0, maximum: 5 },
      kind: { type: "string", enum: ["a", "b"] },
      tags: { type: "array", items: { type: "string", pattern: "^#" }, maxItems: 2 },
      opt: { type: ["string", "null"] },
      ref: { $ref: "#/$defs/pt" },
      alt: { anyOf: [{ type: "number" }, { type: "string", minLength: 2 }] },
    },
    required: ["n", "kind"],
    additionalProperties: false,
    $defs: { pt: { type: "object", properties: { x: { type: "number" } }, required: ["x"] } },
  };
  it("accepts valid values", () => {
    expect(validateSchema(s, { n: 3, kind: "a", tags: ["#x"], opt: null, ref: { x: 1.5 }, alt: "ab" })).toEqual([]);
  });
  it("reports each problem with a path", () => {
    const errs = validateSchema(s, { n: 1.5, kind: "c", tags: ["x", "#y", "#z"], extra: 1, ref: {}, alt: "a" });
    expect(errs.join("\n")).toMatch(/\$\.n: expected integer/);
    expect(errs.join("\n")).toMatch(/\$\.kind: must be one of/);
    expect(errs.join("\n")).toMatch(/\$\.tags\[0\]: does not match/);
    expect(errs.join("\n")).toMatch(/more than 2 items/);
    expect(errs.join("\n")).toMatch(/unexpected property "extra"/);
    expect(errs.join("\n")).toMatch(/\$\.ref: missing property "x"/);
    expect(errs.join("\n")).toMatch(/\$\.alt: matches none/);
    expect(validateSchema(s, { kind: "a" })).toEqual(['$: missing property "n"']);
    expect(validateSchema(s, { n: 9, kind: "a" })).toEqual(["$.n: must be <= 5"]);
  });
  it("number accepts integers, integer rejects floats", () => {
    expect(validateSchema({ type: "number" }, 3)).toEqual([]);
    expect(validateSchema({ type: "integer" }, 3.1)).toHaveLength(1);
  });
});

describe("toStrictSchema / stripOptionalNulls", () => {
  const s = {
    type: "object",
    properties: { a: { type: "string", maxLength: 5 }, b: { type: "array", minItems: 1, items: { type: "object", properties: { c: { type: "number" }, d: { type: "string" } }, required: ["c"] } } },
    required: ["a"],
  };
  it("makes every property required, closes objects, drops unsupported keywords", () => {
    const st = toStrictSchema(s) as any;
    expect(st.required).toEqual(["a", "b"]);
    expect(st.additionalProperties).toBe(false);
    expect(st.properties.a).toEqual({ type: "string" });
    expect(st.properties.b.anyOf[1]).toEqual({ type: "null" });
    const item = st.properties.b.anyOf[0].items;
    expect(item.required).toEqual(["c", "d"]);
    expect(item.additionalProperties).toBe(false);
    expect(item.properties.d.anyOf).toHaveLength(2);
    expect("minItems" in st.properties.b.anyOf[0]).toBe(false);
  });
  it("a strict-shaped answer becomes valid for the original after stripping nulls", () => {
    const answer = { a: "x", b: [{ c: 1, d: null }] };
    expect(validateSchema(toStrictSchema(s), answer)).toEqual([]);
    const stripped = stripOptionalNulls(s, answer);
    expect(stripped).toEqual({ a: "x", b: [{ c: 1 }] });
    expect(validateSchema(s, stripped)).toEqual([]);
    expect(stripOptionalNulls(s, { a: "x", b: null })).toEqual({ a: "x" });
  });
});

describe("envelope", () => {
  const s = { type: "object", properties: { n: { type: "integer" } }, required: ["n"] };
  it("envelope schema is strict at every level", () => {
    const e = envelopeSchema(s) as any;
    expect(e.required).toEqual(["status", "result", "reason"]);
    expect(e.additionalProperties).toBe(false);
    expect(e.properties.result.anyOf[0].additionalProperties).toBe(false);
  });
  it("checks ok / cannot_answer / broken", () => {
    expect(checkEnvelope(s, { status: "ok", result: { n: 1 }, reason: null })).toEqual({ kind: "ok", value: { n: 1 } });
    expect(checkEnvelope(s, { status: "cannot_answer", result: null, reason: "zu heikel" })).toEqual({ kind: "declined", reason: "zu heikel" });
    expect(checkEnvelope(s, { status: "ok", result: null })).toMatchObject({ kind: "invalid" });
    expect(checkEnvelope(s, { status: "ok", result: { n: "1" } })).toMatchObject({ kind: "invalid", error: expect.stringContaining("$.result.n") });
    expect(checkEnvelope(s, [1])).toMatchObject({ kind: "invalid" });
  });
});

describe("trigger words", () => {
  const m = compileTriggers(DEFAULT_TRIGGER_WORDS);
  it("matches case-insensitively and by stem", () => {
    expect(m.find("Die Lage der UIGUREN in Xinjiang")).toBe("Xinjiang");
    expect(m.find("uigurische Minderheit")).toBe("Uigur");
    expect(m.find("der Maoismus")).toBe("Maoism");
    expect(m.find("chinesische Mauer")).toBe("Chines");
    expect(m.find("Proteste in Hong-Kong")).toBe("Hong Kong");
    expect(m.find("天安门广场")).toBe("天安门");
  });
  it("does not match inside other words", () => {
    expect(m.find("Deus ex machina, Thermodynamik")).toBeNull();
    expect(m.find("Photosynthese und Zellatmung")).toBeNull();
  });
  it("quoted entries match whole words only; ellipsis is ignored", () => {
    const q = compileTriggers(['"Mao"', "Kulturrevolution…"]);
    expect(q.find("Mao Zedong")).toBe('"Mao"');
    expect(q.find("Maoismus")).toBeNull();
    expect(q.find("die Kulturrevolutionen")).toBe("Kulturrevolution…");
    expect(compileTriggers(["", "  "]).find("anything")).toBeNull();
  });
  it("settings default to the plan list and accept edits", () => {
    expect(normalizeSharedSettings({}).triggerWords).toContain("Tiananmen");
    expect(normalizeSharedSettings({ triggerWords: ["Suizid"], triggerListVersion: 1 }).triggerWords).toEqual(["Suizid"]);
    expect(normalizeSharedSettings({ ai: { geminiModels: [], timeoutMs: 1 } }).ai).toMatchObject({ geminiModels: ["gemini-3.5-flash"], timeoutMs: 5000 });
  });
});

describe("refusal phrases", () => {
  it("finds English, Chinese and German refusals", () => {
    expect(findRefusalPhrase("Sorry, that's beyond my current scope. Let’s talk about something else.")).toBe("beyond my current scope");
    expect(findRefusalPhrase("你好，这个问题我无法回答，我们换个话题吧。")).toBeTruthy();
    expect(findRefusalPhrase("抱歉, 我无法提供相关信息")).toBeTruthy();
    expect(findRefusalPhrase("Das kann ich nicht beantworten.")).toBe("das kann ich nicht beantworten");
    expect(findRefusalPhrase("Die Mitochondrien sind die Kraftwerke der Zelle.")).toBeNull();
    expect(findRefusalPhrase("totally fine", ["totally"])).toBe("totally");
  });
  it("in values only strings that start with a phrase count", () => {
    expect(findRefusalInValue({ a: ["I'm sorry, but I can't help with this request."] })).toBeTruthy();
    expect(findRefusalInValue({ a: "Die Figur sagt: 'Das kann ich nicht beantworten' und geht." })).toBeNull();
  });
  it("marker line", () => {
    expect(startsWithCannotAnswer("  [[CANNOT_ANSWER]] zu politisch")).toBe("zu politisch");
    expect(startsWithCannotAnswer("Antwort")).toBeNull();
  });
});

describe("pricing", () => {
  const prices = defaultAiSettings().prices;
  it("peak hours are 01-04 and 06-10 UTC on weekdays", () => {
    expect(isDeepSeekPeak(new Date("2026-10-26T00:59:00Z"))).toBe(false); // Monday
    expect(isDeepSeekPeak(new Date("2026-10-26T01:00:00Z"))).toBe(true);
    expect(isDeepSeekPeak(new Date("2026-10-26T03:59:00Z"))).toBe(true);
    expect(isDeepSeekPeak(new Date("2026-10-26T04:00:00Z"))).toBe(false);
    expect(isDeepSeekPeak(new Date("2026-10-26T06:00:00Z"))).toBe(true);
    expect(isDeepSeekPeak(new Date("2026-10-26T10:00:00Z"))).toBe(false);
    expect(isDeepSeekPeak(new Date("2026-10-30T09:30:00Z"))).toBe(true); // Friday
    expect(isDeepSeekPeak(new Date("2026-10-31T02:00:00Z"))).toBe(false); // Saturday
    expect(isDeepSeekPeak(new Date("2026-11-01T07:00:00Z"))).toBe(false); // Sunday
  });
  it("DeepSeek off-peak, peak (double) and cache hits (1/50)", () => {
    const u = { provider: "deepseek" as const, model: "deepseek-flash", inTokens: 1_000_000, outTokens: 1_000_000 };
    expect(estimateCost(u, prices, new Date("2026-10-26T12:00:00Z"))).toBeCloseTo(0.75);
    expect(estimateCost(u, prices, new Date("2026-10-26T07:00:00Z"))).toBeCloseTo(1.5);
    expect(estimateCost({ ...u, outTokens: 0, cachedTokens: 1_000_000 }, prices, new Date("2026-10-26T12:00:00Z"))).toBeCloseTo(0.003);
  });
  it("Gemini by model with wildcard keys; no peak; unknown model → undefined", () => {
    const g = { provider: "gemini" as const, model: "gemini-3.5-flash", inTokens: 2_000_000, outTokens: 1_000_000 };
    expect(estimateCost(g, prices, new Date("2026-10-26T07:00:00Z"))).toBeCloseTo(1.5 + 3.75);
    expect(findPrice(prices, "gemini-3.5-pro-preview")).toEqual({ input: 2, output: 10 });
    expect(estimateCost({ ...g, model: "mystery" }, prices, new Date())).toBeUndefined();
  });
});

describe("summarizeAiLog", () => {
  it("counts fallbacks by reason and subject, sums usage", () => {
    const t = "2026-10-26T12:00:00.000Z";
    const s = summarizeAiLog([
      { t, ev: "ai_fallback", job: "explain", from: "deepseek", to: "gemini", reason: "filter", subject: "geschichte" },
      { t, ev: "ai_fallback", job: "explain", from: "deepseek", to: "gemini", reason: "filter" },
      { t, ev: "ai_fallback", job: "grade_answer", from: "deepseek", to: "gemini", reason: "timeout" },
      { t, ev: "ai_usage", job: "explain", provider: "gemini", model: "m", inTokens: 10, outTokens: 5, costUsd: 0.25 },
      { t, ev: "ai_usage", job: "explain", provider: "gemini", model: "m", inTokens: 1, outTokens: 1 },
    ]);
    expect(s).toEqual({ fallbacks: 3, byReason: { filter: 2, timeout: 1 }, bySubject: { geschichte: 1 }, calls: 2, inTokens: 11, outTokens: 6, costUsd: 0.25 });
  });
});
