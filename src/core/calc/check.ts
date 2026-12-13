// Numeric check of a `calc` reference solution (plan §15.6): every `checks` entry is recomputed (zeros put back in,
// derivatives against a central difference, integrals by adaptive Simpson, limits approached). Pack import skips a
// calc task with a failed check, and the P4 generator drops it. Not a proof: sympy (scripts/calc-check.py) is the
// stricter check on the PC.

import type { CalcCheck, CalcPayload } from "../model/task";
import { type Expr, close, evaluate, freeVars, parseExpr, sameFunction, SAMPLE_POINTS } from "./expr";
import { finalRef } from "./finals";

export interface CheckIssue {
  /** Index into `checks`, or null for a problem with a final. */
  check: number | null;
  message: string;
}

/** More points than SAMPLE_POINTS, for functions defined only far from 0 (ln(x − 4)). */
const CHECK_POINTS = [...SAMPLE_POINTS, 4.73, 6.29, 9.41, 13.7, -4.6, -7.9, 0.061, 0.47];

type Fn = (x: number) => number;

function term(src: string, variable: string, what: string): { e: Expr; fn: Fn } | string {
  const r = parseExpr(src);
  if (!r.ok) return `${what} "${src}" is not readable (${r.error})`;
  const other = [...freeVars(r.expr)].filter((v) => v !== variable);
  if (other.length) return `${what} "${src}" uses ${other.join(", ")} (only ${variable})`;
  const e = r.expr;
  return { e, fn: (x) => evaluate(e, { [variable]: x }) };
}

function constant(src: string, what: string): number | string {
  const r = parseExpr(src);
  if (!r.ok) return `${what} "${src}" is not readable (${r.error})`;
  if (freeVars(r.expr).size) return `${what} "${src}" is not a number`;
  const v = evaluate(r.expr);
  return Number.isNaN(v) ? `${what} "${src}" is undefined` : v;
}

const fmt = (x: number): string => (Number.isFinite(x) ? String(Math.round(x * 1e8) / 1e8) : String(x));

/** Zero of f at v: |f(v)| tiny next to f's size nearby, or a sign change within `tol`. */
function isZero(f: Fn, v: number, tol = 0): boolean {
  const y = f(v);
  const scale = Math.max(1, ...[f(v - 1), f(v + 1)].filter(Number.isFinite).map(Math.abs));
  if (Number.isFinite(y) && Math.abs(y) <= 1e-8 * scale) return true;
  const d = Math.max(tol, 1e-7 * Math.max(1, Math.abs(v)));
  const a = f(v - d);
  const b = f(v + d);
  // A sign change counts only where f stays below its size one unit away: across a pole (1/(x − 2) at 2) it flips
  // through ±∞.
  if (Number.isFinite(a) && Number.isFinite(b) && a * b <= 0 && Math.max(Math.abs(a), Math.abs(b)) <= scale) return true;
  if (tol > 0) {
    // Rounded zero: the smallest |f| on [v − tol, v + tol] is tiny.
    let min = Infinity;
    for (let k = 0; k <= 200; k++) min = Math.min(min, Math.abs(f(v - tol + (2 * tol * k) / 200)));
    return min <= 1e-6 * scale;
  }
  return false;
}

/** Range and grid of the zero scan (school tasks have their zeros well inside). */
const SCAN = 100;
const SCAN_STEP = 1 / 64;
const PERIODIC = /\b(sin|cos|tan|cot)\b/;

/** |f(z)| tiny next to f's size around z. */
function tinyAt(f: Fn, z: number, rel: number): boolean {
  const y = f(z);
  const scale = Math.max(1, ...[f(z - 1), f(z + 1)].filter(Number.isFinite).map(Math.abs));
  return Number.isFinite(y) && Math.abs(y) <= rel * scale;
}

/**
 * Real zeros of f on [−100, 100]: sign changes (bisected; poles drop out because |f| stays large) and points where
 * |f| touches 0 without a sign change (double zeros). Used to find zeros the finals miss.
 */
export function scanZeros(f: Fn): number[] {
  const zs: number[] = [];
  const push = (z: number) => {
    if (!zs.some((x) => Math.abs(x - z) <= 1e-6 * Math.max(1, Math.abs(z)))) zs.push(z);
  };
  const n = Math.round((2 * SCAN) / SCAN_STEP);
  let x0 = -SCAN;
  let y0 = f(x0);
  let yPrev = NaN;
  for (let k = 1; k <= n; k++) {
    const x1 = -SCAN + k * SCAN_STEP;
    const y1 = f(x1);
    if (Number.isFinite(y0) && Number.isFinite(y1)) {
      if (y0 === 0) push(x0);
      else if (y0 * y1 < 0) {
        let a = x0;
        let b = x1;
        for (let i = 0; i < 80; i++) {
          const m = (a + b) / 2;
          const ym = f(m);
          if (!Number.isFinite(ym)) break;
          if (Math.sign(ym) === Math.sign(f(a))) a = m;
          else b = m;
        }
        const z = (a + b) / 2;
        if (tinyAt(f, z, 1e-6)) push(z);
      } else if (Number.isFinite(yPrev) && Math.abs(y0) < Math.abs(yPrev) && Math.abs(y0) <= Math.abs(y1) && Math.sign(yPrev) === Math.sign(y0)) {
        // Local minimum of |f| without a sign change: golden section, then is it a zero?
        let a = x0 - SCAN_STEP;
        let b = x1;
        const g = (Math.sqrt(5) - 1) / 2;
        for (let i = 0; i < 80; i++) {
          const c = b - g * (b - a);
          const d = a + g * (b - a);
          if (Math.abs(f(c)) < Math.abs(f(d))) b = d;
          else a = c;
        }
        const z = (a + b) / 2;
        if (tinyAt(f, z, 1e-10)) push(z);
      }
    }
    yPrev = y0;
    x0 = x1;
    y0 = y1;
  }
  return zs.sort((a, b) => a - b);
}

/** Finals that no check names: their values would go unchecked (generated tasks must have none). */
export function uncoveredFinals(p: CalcPayload): number[] {
  const named = new Set<number>();
  for (const c of p.checks ?? []) {
    const f = (c as { final?: number | number[] }).final;
    for (const i of Array.isArray(f) ? f : f === undefined ? [] : [f]) named.add(i);
  }
  return p.final.map((_, i) => i).filter((i) => !named.has(i));
}

/** F' = f at ≥ 3 points (central difference). */
function derivativeMatches(F: Fn, f: Fn): boolean | "few" {
  let counted = 0;
  for (const x of CHECK_POINTS) {
    const h = 1e-5 * Math.max(1, Math.abs(x));
    const a = F(x + h);
    const b = F(x - h);
    const want = f(x);
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(want)) continue;
    const num = (a - b) / (2 * h);
    if (!close(num, want, 1e-5, 1e-6)) return false;
    counted++;
  }
  return counted >= 3 || "few";
}

/** Adaptive Simpson; NaN when f is undefined somewhere on the interval. */
export function integrate(f: Fn, a: number, b: number, eps = 1e-10): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  if (a === b) return 0;
  let bad = false;
  const g = (x: number): number => {
    const y = f(x);
    if (!Number.isFinite(y)) bad = true;
    return y;
  };
  const simpson = (l: number, r: number, fl: number, fm: number, fr: number) => ((r - l) / 6) * (fl + 4 * fm + fr);
  const rec = (l: number, r: number, fl: number, fm: number, fr: number, whole: number, e: number, depth: number): number => {
    const m = (l + r) / 2;
    const lm = (l + m) / 2;
    const rm = (m + r) / 2;
    const flm = g(lm);
    const frm = g(rm);
    const left = simpson(l, m, fl, flm, fm);
    const right = simpson(m, r, fm, frm, fr);
    if (bad) return NaN;
    if (depth <= 0 || Math.abs(left + right - whole) <= 15 * e) return left + right + (left + right - whole) / 15;
    return rec(l, m, fl, flm, fm, left, e / 2, depth - 1) + rec(m, r, fm, frm, fr, right, e / 2, depth - 1);
  };
  // Start on 16 pieces so narrow features are not missed.
  const n = 16;
  let sum = 0;
  for (let k = 0; k < n; k++) {
    const l = a + ((b - a) * k) / n;
    const r = a + ((b - a) * (k + 1)) / n;
    const fl = g(l);
    const fm = g((l + r) / 2);
    const fr = g(r);
    if (bad) return NaN;
    sum += rec(l, r, fl, fm, fr, simpson(l, r, fl, fm, fr), eps / n, 40);
    if (bad) return NaN;
  }
  return sum;
}

/** Values of f on the way to `at` (one side, or both sides for a two-sided limit). */
function approach(f: Fn, at: number, side?: "left" | "right"): number[][] {
  if (at === Infinity) return [[1e3, 1e4, 1e5, 1e6].map(f)];
  if (at === -Infinity) return [[-1e3, -1e4, -1e5, -1e6].map(f)];
  const steps = [1e-3, 1e-4, 1e-5, 1e-6].map((h) => h * Math.max(1, Math.abs(at)));
  const sides: number[][] = [];
  if (side !== "left") sides.push(steps.map((h) => f(at + h)));
  if (side !== "right") sides.push(steps.map((h) => f(at - h)));
  return sides;
}

function limitIssue(c: Extract<CalcCheck, { kind: "limit" }>, f: Fn, at: number, target: number | undefined): string | null {
  for (const vals of approach(f, at, c.side)) {
    const last = vals.slice(-2);
    if (last.some((y) => Number.isNaN(y))) return `f is undefined near ${c.at}`;
    if (c.diverges) {
      const sign = c.diverges === "+inf" ? 1 : -1;
      const [a, b] = last as [number, number];
      if (!(sign * a > 1e3 && sign * b > sign * a)) return `f does not go to ${c.diverges} (${fmt(a)}, ${fmt(b)})`;
      continue;
    }
    if (target === undefined) return "limit needs value, final or diverges";
    const tol = 1e-3 * Math.max(1, Math.abs(target));
    if (last.some((y) => !(Math.abs(y - target) <= tol))) return `f approaches ${fmt(last[1]!)}, not ${fmt(target)}`;
  }
  return null;
}

/** Problems with the reference solution of a calc task; empty = every final and check is consistent. */
export function verifyCalc(p: CalcPayload): CheckIssue[] {
  const variable = p.variable ?? "x";
  const issues: CheckIssue[] = [];
  const refs = p.final.map((f, i) => {
    const r = finalRef(f);
    if (!r) issues.push({ check: null, message: `final ${i} (${f.label}): reference is missing or not readable` });
    else if (r.kind === "expr") {
      const other = [...freeVars(r.e)].filter((v) => v !== variable);
      if (other.length) issues.push({ check: null, message: `final ${i} (${f.label}) uses ${other.join(", ")} (only ${variable})` });
    }
    return r;
  });
  const valueOf = (i: number | undefined, at: number): { v: number; tolerance?: number } | string => {
    if (i === undefined) return `check ${at} names no final and has no value`;
    const r = refs[i];
    if (!r) return `check ${at}: final ${i} does not exist or is broken`;
    if (r.kind !== "value") return `check ${at}: final ${i} is a term, not a number`;
    return r;
  };
  const exprOf = (i: number | undefined, at: number): Expr | string => {
    if (i === undefined) return `check ${at} names no final`;
    const r = refs[i];
    if (!r) return `check ${at}: final ${i} does not exist or is broken`;
    if (r.kind !== "expr") return `check ${at}: final ${i} is a number, not a term`;
    return r.e;
  };
  const sameNumber = (got: number, want: { v: number; tolerance?: number }) =>
    want.tolerance !== undefined && want.tolerance > 0 ? Math.abs(got - want.v) <= want.tolerance * (1 + 1e-9) + 1e-12 : close(got, want.v, 1e-7, 1e-9);

  (p.checks ?? []).forEach((c, at) => {
    const fail = (message: string): void => {
      issues.push({ check: at, message: `${c.kind}: ${message}` });
    };
    switch (c.kind) {
      case "value": {
        const got = constant(c.expr, "expr");
        if (typeof got === "string") return fail(got);
        const want = c.value !== undefined ? { v: c.value } : valueOf(c.final, at);
        if (typeof want === "string") return fail(want);
        if (!sameNumber(got, want)) fail(`${c.expr} = ${fmt(got)}, not ${fmt(want.v)}`);
        return;
      }
      case "root":
      case "solve": {
        const f =
          c.kind === "root"
            ? term(c.f, variable, "f")
            : (() => {
                const l = term(c.lhs, variable, "lhs");
                const r = term(c.rhs, variable, "rhs");
                if (typeof l === "string") return l;
                if (typeof r === "string") return r;
                return { e: l.e, fn: (x: number) => l.fn(x) - r.fn(x) };
              })();
        if (typeof f === "string") return fail(f);
        if (!c.final.length) return fail("no finals named");
        const named: { v: number; tolerance?: number }[] = [];
        for (const i of c.final) {
          const want = valueOf(i, at);
          if (typeof want === "string") return fail(want);
          if (!isZero(f.fn, want.v, want.tolerance ?? 0)) fail(`${fmt(want.v)} (final ${i}) is no solution: value ${fmt(f.fn(want.v))}`);
          named.push(want);
        }
        // All of them: a zero the finals miss makes the reference wrong (periodic terms are not scanned).
        const src = c.kind === "root" ? c.f : `${c.lhs} ${c.rhs}`;
        if (!PERIODIC.test(src)) {
          for (const z of scanZeros(f.fn)) {
            if (!named.some((w) => Math.abs(w.v - z) <= Math.max(w.tolerance ?? 0, 1e-4 * Math.max(1, Math.abs(z))))) fail(`there is another solution at ≈ ${fmt(z)} that no final names`);
          }
        }
        return;
      }
      case "derivative":
      case "antiderivative": {
        const f = term(c.f, variable, "f");
        if (typeof f === "string") return fail(f);
        const otherSrc = c.kind === "derivative" ? c.df : c.F;
        let other: Fn;
        if (otherSrc !== undefined) {
          const t = term(otherSrc, variable, c.kind === "derivative" ? "df" : "F");
          if (typeof t === "string") return fail(t);
          other = t.fn;
        } else {
          const e = exprOf(c.final, at);
          if (typeof e === "string") return fail(e);
          other = (x) => evaluate(e, { [variable]: x });
        }
        const ok = c.kind === "derivative" ? derivativeMatches(f.fn, other) : derivativeMatches(other, f.fn);
        if (ok === "few") fail("fewer than 3 points where both terms are defined");
        else if (!ok) fail(c.kind === "derivative" ? `the derivative of ${c.f} is not that term` : `that term is no antiderivative of ${c.f}`);
        return;
      }
      case "integral": {
        const f = term(c.f, variable, "f");
        if (typeof f === "string") return fail(f);
        const a = constant(c.a, "a");
        const b = constant(c.b, "b");
        if (typeof a === "string") return fail(a);
        if (typeof b === "string") return fail(b);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return fail("infinite bounds are not checked");
        const want = c.value !== undefined ? { v: c.value } : valueOf(c.final, at);
        if (typeof want === "string") return fail(want);
        const got = integrate(f.fn, a, b);
        if (Number.isNaN(got)) return fail(`f is undefined on [${c.a}, ${c.b}]`);
        const ok = want.tolerance !== undefined && want.tolerance > 0 ? Math.abs(got - want.v) <= want.tolerance * (1 + 1e-9) + 1e-12 : close(got, want.v, 1e-6, 1e-8);
        if (!ok) fail(`the integral is ${fmt(got)}, not ${fmt(want.v)}`);
        return;
      }
      case "limit": {
        const f = term(c.f, variable, "f");
        if (typeof f === "string") return fail(f);
        const at0 = c.at.trim() === "inf" || c.at.trim() === "+inf" ? Infinity : c.at.trim() === "-inf" ? -Infinity : constant(c.at, "at");
        if (typeof at0 === "string") return fail(at0);
        let target: number | undefined;
        if (!c.diverges) {
          const want = c.value !== undefined ? { v: c.value } : valueOf(c.final, at);
          if (typeof want === "string") return fail(want);
          target = want.v;
        }
        const msg = limitIssue(c, f.fn, at0, target);
        if (msg) fail(msg);
        return;
      }
      case "equal": {
        const a = term(c.a, variable, "a");
        if (typeof a === "string") return fail(a);
        let b: Expr;
        if (c.b !== undefined) {
          const t = term(c.b, variable, "b");
          if (typeof t === "string") return fail(t);
          b = t.e;
        } else {
          const e = exprOf(c.final, at);
          if (typeof e === "string") return fail(e);
          b = e;
        }
        if (!sameFunction(a.e, b)) fail(`${c.a} and ${c.b ?? `final ${c.final}`} differ`);
        return;
      }
      default:
        fail("unknown check");
    }
  });
  return issues;
}
