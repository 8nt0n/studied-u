import { describe, expect, it } from "vitest";
import { evaluate, freeVars, parseExpr, sameFunction, toAscii } from "../../src/core/calc/expr";

const val = (s: string, env: Record<string, number> = {}): number => {
  const r = parseExpr(s);
  if (!r.ok) throw new Error(`${s}: ${r.error}`);
  return evaluate(r.expr, env);
};

describe("parseExpr / evaluate", () => {
  it.each([
    ["2", 2],
    ["2,5", 2.5],
    ["-3.25", -3.25],
    ["1/2", 0.5],
    ["2^3^2", 512],
    ["-2^2", -4],
    ["(-2)^2", 4],
    ["2^-3", 0.125],
    ["3·4", 12],
    ["3×4 − 2", 10],
    ["12 ÷ 4", 3],
    ["sqrt(2)/2", Math.SQRT2 / 2],
    ["√9", 3],
    ["2pi", 2 * Math.PI],
    ["π/2", Math.PI / 2],
    ["e^2", Math.E ** 2],
    ["ln(e^3)", 3],
    ["lg 1000", 3],
    ["log(100)", 2],
    ["root(8, 3)", 2],
    ["root(-8, 3)", -2],
    ["(-8)^(1/3)", -2],
    ["|-3|", 3],
    ["2|-3|+1", 7],
    ["5!", 120],
    ["sin(pi/2)", 1],
    ["sin^2(pi/4) + cos^2(pi/4)", 1],
    ["x²", 9],
    ["x⁻¹", 1 / 3],
  ])("%s = %d", (s, v) => {
    expect(val(s, { x: 3 })).toBeCloseTo(v, 9);
  });

  it.each([
    ["\\frac{3}{2}", 1.5],
    ["\\dfrac{1}{4}", 0.25],
    ["\\frac12", 0.5],
    ["2\\sqrt{3}", 2 * Math.sqrt(3)],
    ["\\sqrt[3]{27}", 3],
    ["\\frac{\\sqrt{2}}{2}", Math.SQRT2 / 2],
    ["e^{-1}", 1 / Math.E],
    ["\\mathrm{e}^{2}", Math.E ** 2],
    ["3 \\cdot 4", 12],
    ["\\left(1+2\\right)^2", 9],
    ["\\log_{2}(8)", 3],
    ["\\ln 2", Math.LN2],
    ["\\pi", Math.PI],
    ["x_1 + x_{2}", 5],
  ])("LaTeX %s = %d", (s, v) => {
    expect(val(s, { x_1: 2, x_2: 3 })).toBeCloseTo(v, 9);
  });

  it("implicit multiplication", () => {
    expect(val("2x", { x: 4 })).toBe(8);
    expect(val("2x^2", { x: 3 })).toBe(18);
    expect(val("2(x+1)", { x: 1 })).toBe(4);
    expect(val("(x+1)(x-1)", { x: 3 })).toBe(8);
    expect(val("x(x+1)", { x: 2 })).toBe(6);
    expect(val("3xe^x", { x: 0 })).toBe(0);
    expect(val("1/2x", { x: 4 })).toBe(2);
    expect(val("sinx", { x: 0 })).toBe(0);
  });

  it("undefined values are NaN, not errors", () => {
    expect(val("sqrt(-1)")).toBeNaN();
    expect(val("ln(0)")).toBeNaN();
    expect(val("1/0")).toBeNaN();
    expect(val("y")).toBeNaN();
    expect(val("(-2)^0.5")).toBeNaN();
  });

  it("reports syntax errors", () => {
    expect(parseExpr("").ok).toBe(false);
    expect(parseExpr("2+").ok).toBe(false);
    expect(parseExpr("(2").ok).toBe(false);
    expect(parseExpr("2 $ 3").ok).toBe(false);
  });

  it("free variables leave out e", () => {
    const r = parseExpr("a x^2 + e^x");
    expect(r.ok && [...freeVars(r.expr)].sort()).toEqual(["a", "x"]);
  });

  it("toAscii keeps the structure", () => {
    expect(toAscii("\\frac{x^{2}}{2}")).toBe("((x^(2))/(2))");
  });
});

describe("sameFunction", () => {
  const same = (a: string, b: string) => {
    const x = parseExpr(a);
    const y = parseExpr(b);
    if (!x.ok || !y.ok) throw new Error("parse");
    return sameFunction(x.expr, y.expr);
  };

  it("finds equal terms in other forms", () => {
    expect(same("6x^2 - 4", "2(3x^2-2)")).toBe(true);
    expect(same("(x-2)(x+2)", "x^2-4")).toBe(true);
    expect(same("e^{2x}", "(e^x)^2")).toBe(true);
    expect(same("\\frac{1}{x}", "x^{-1}")).toBe(true);
    expect(same("ln(x^2)", "2ln(|x|)")).toBe(true);
  });

  it("tells different terms apart", () => {
    expect(same("6x^2 - 4", "6x^2 + 4")).toBe(false);
    expect(same("2x", "x^2")).toBe(false);
    expect(same("-x^2", "(-x)^2")).toBe(false);
    expect(same("a x", "x")).toBe(false);
  });
});
