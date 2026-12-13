import { describe, expect, it } from "vitest";
import { verifyCalc, integrate } from "../../src/core/calc/check";
import { checkFinal, checkFinals, fieldText } from "../../src/core/calc/finals";
import type { CalcFinal, CalcPayload } from "../../src/core/model/task";

const state = (f: CalcFinal, typed: string, v = "x") => checkFinal(f, typed, v).state;

describe("checkFinal: numbers", () => {
  const two: CalcFinal = { label: "x", value: 2 };
  it.each(["2", "x = 2", "x=2,0", " 2 ", "\\frac{4}{2}", "4/2", "x_0 = 2"])("2 accepts %s", (t) => expect(state(two, t)).toBe("ok"));
  it.each(["3", "-2", "x = 2,1"])("2 rejects %s", (t) => expect(state(two, t)).toBe("wrong"));

  it("empty and unreadable fields", () => {
    expect(state(two, "  ")).toBe("empty");
    expect(state(two, "2 +")).toBe("unreadable");
    expect(checkFinal(two, "2x", "x").note).toBe("keine Zahl");
    expect(state(two, "sqrt(-4)")).toBe("unreadable");
  });

  it("rounded decimals need 2 places and the right rounding", () => {
    const r2: CalcFinal = { label: "x", expr: "sqrt(2)" };
    expect(state(r2, "\\sqrt{2}")).toBe("ok");
    expect(state(r2, "√2")).toBe("ok");
    expect(state(r2, "x ≈ 1,41")).toBe("ok");
    expect(state(r2, "x \\approx 1,414")).toBe("ok");
    expect(state(r2, "1,4")).toBe("wrong");
    expect(state(r2, "1,42")).toBe("wrong");
    const third: CalcFinal = { label: "p", value: 1 / 3 };
    expect(state(third, "1/3")).toBe("ok");
    expect(state(third, "0,33")).toBe("ok");
    expect(state(third, "0,34")).toBe("wrong");
  });

  it("tolerance", () => {
    const t: CalcFinal = { label: "x", value: 1.5, tolerance: 0.05 };
    expect(state(t, "1,54")).toBe("ok");
    expect(state(t, "1,56")).toBe("wrong");
  });

  it("units and percent", () => {
    const a: CalcFinal = { label: "A", value: 4.5, unit: "FE" };
    expect(state(a, "A = 4,5 FE")).toBe("ok");
    expect(state(a, "4,5")).toBe("ok");
    expect(state({ label: "A", value: 12 }, "12 cm²")).toBe("ok");
    expect(state({ label: "v", value: 3 }, "3 m/s")).toBe("ok");
    expect(state({ label: "P", value: 0.25 }, "25 %")).toBe("ok");
    expect(state({ label: "P", value: 1 / 3 }, "33,33%")).toBe("ok");
    expect(state({ label: "P", value: 25, unit: "%" }, "25 %")).toBe("ok");
    expect(fieldText("x = 1.000").text).toBe("1000");
  });

  it("pi and e stay numbers", () => {
    expect(state({ label: "A", expr: "2pi" }, "2\\pi")).toBe("ok");
    expect(state({ label: "A", expr: "2pi" }, "6,28")).toBe("ok");
    expect(state({ label: "y", expr: "e^2" }, "e^2")).toBe("ok");
  });
});

describe("checkFinal: terms", () => {
  const d: CalcFinal = { label: "f'(x)", expr: "6x^2 - 4" };
  it.each(["6x^2-4", "f'(x) = 6x^2 - 4", "2(3x^2-2)", "6x²−4", "-4+6\\cdot x^{2}"])("accepts %s", (t) => expect(state(d, t)).toBe("ok"));
  it.each(["6x^2+4", "6x-4", "3x^2-4"])("rejects %s", (t) => expect(state(d, t)).toBe("wrong"));
  it("names a wrong variable", () => {
    const v = checkFinal(d, "6t^2-4", "x");
    expect(v.state).toBe("wrong");
    expect(v.note).toContain("t");
  });
  it("other variable name", () => {
    expect(state({ label: "s'(t)", expr: "2t" }, "2t", "t")).toBe("ok");
  });
});

describe("checkFinals: sets", () => {
  const zeros: CalcFinal[] = [
    { label: "x_1", value: -2, set: "x" },
    { label: "x_2", value: 2, set: "x" },
  ];
  it("any order inside a set", () => {
    expect(checkFinals(zeros, ["2", "-2"]).map((v) => v.state)).toEqual(["ok", "ok"]);
    expect(checkFinals(zeros, ["-2", "2"]).map((v) => v.state)).toEqual(["ok", "ok"]);
  });
  it("the same value twice counts once", () => {
    const s = checkFinals(zeros, ["2", "2"]).map((v) => v.state);
    expect(s.filter((x) => x === "ok")).toHaveLength(1);
    expect(s.filter((x) => x === "wrong")).toHaveLength(1);
  });
  it("without a set the order matters", () => {
    const fixed: CalcFinal[] = [
      { label: "x_H", value: -1 },
      { label: "x_T", value: 1 },
    ];
    expect(checkFinals(fixed, ["1", "-1"]).map((v) => v.state)).toEqual(["wrong", "wrong"]);
  });
});

const calc = (over: Partial<CalcPayload>): CalcPayload => ({ question: "q", steps: [{ text: "s" }], final: [], ...over });

describe("verifyCalc", () => {
  it("passes a correct reference", () => {
    const p = calc({
      final: [
        { label: "f'(x)", expr: "6x^2 - 4" },
        { label: "x_1", value: -Math.sqrt(2 / 3), set: "x" },
        { label: "x_2", value: Math.sqrt(2 / 3), set: "x" },
        { label: "A", value: 4 / 3 },
      ],
      checks: [
        { kind: "derivative", f: "2x^3 - 4x + 1", final: 0 },
        { kind: "root", f: "6x^2 - 4", final: [1, 2] },
        { kind: "integral", f: "x^2", a: "0", b: "2", value: 8 / 3 },
        { kind: "integral", f: "1 - x^2", a: "-1", b: "1", final: 3 },
        { kind: "antiderivative", f: "3x^2", F: "x^3 + 5" },
        { kind: "limit", f: "sin(x)/x", at: "0", value: 1 },
        { kind: "limit", f: "(1 + 1/x)^x", at: "inf", value: Math.E },
        { kind: "limit", f: "1/x", at: "0", side: "right", diverges: "+inf" },
        { kind: "solve", lhs: "2^x", rhs: "8", final: [] },
        { kind: "equal", a: "(x-2)(x+2)", b: "x^2 - 4" },
        { kind: "value", expr: "ln(e^3)", value: 3 },
      ],
    });
    // The empty solve list is the only problem.
    expect(verifyCalc(p).map((i) => i.check)).toEqual([8]);
  });

  it("finds wrong references", () => {
    const p = calc({
      final: [
        { label: "f'(x)", expr: "6x^2 + 4" },
        { label: "x_0", value: 1.5 },
        { label: "A", value: 2.6 },
        { label: "x", value: 1.41 },
      ],
      checks: [
        { kind: "derivative", f: "2x^3 - 4x", final: 0 },
        { kind: "root", f: "x^2 - 2", final: [1] },
        { kind: "integral", f: "x^2", a: "0", b: "2", final: 2 },
        { kind: "limit", f: "sin(x)/x", at: "0", value: 0 },
        // Rounded final without a tolerance: flagged.
        { kind: "root", f: "x^2 - 2", final: [3] },
      ],
    });
    // Each check is flagged (the root checks also for the zero −√2 they leave out).
    expect([...new Set(verifyCalc(p).map((i) => i.check))]).toEqual([0, 1, 2, 3, 4]);
  });

  it("accepts a rounded final with a tolerance", () => {
    const p = calc({ final: [{ label: "x", value: 1.26, tolerance: 0.005 }], checks: [{ kind: "root", f: "x^3 - 2", final: [0] }] });
    expect(verifyCalc(p)).toEqual([]);
  });

  it("reports broken finals and foreign variables", () => {
    const p = calc({
      final: [{ label: "x", expr: "2 +" }, { label: "y", expr: "a x" }],
      checks: [{ kind: "equal", a: "2y", b: "y + y" }],
    });
    expect(verifyCalc(p)).toHaveLength(3);
    expect(verifyCalc(calc({ variable: "t", final: [{ label: "v", expr: "2t" }], checks: [{ kind: "derivative", f: "t^2", final: 0 }] }))).toEqual([]);
  });

  it("finds domain problems", () => {
    const p = calc({ final: [{ label: "A", value: 1 }], checks: [{ kind: "integral", f: "ln(x)", a: "-1", b: "1", final: 0 }] });
    expect(verifyCalc(p)[0]!.message).toContain("undefined");
  });
});

describe("integrate", () => {
  it("handles roots at the edge and oscillation", () => {
    expect(integrate(Math.sqrt, 0, 1)).toBeCloseTo(2 / 3, 8);
    expect(integrate(Math.sin, 0, Math.PI)).toBeCloseTo(2, 9);
    expect(integrate((x) => Math.exp(-x * x), -5, 5)).toBeCloseTo(Math.sqrt(Math.PI), 8);
  });
});
