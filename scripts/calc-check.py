#!/usr/bin/env python3
"""Checks the reference solutions of `calc` tasks in quiz packs with sympy (plan §15.6, §15.8 P2).

Usage: python3 scripts/calc-check.py <pack.json> [...]   (pack-check.mjs runs it for packs with calc tasks)

Stricter than the plugin's numeric check (src/core/calc/check.ts): derivatives and antiderivatives are compared
symbolically, integrals and limits computed exactly where sympy can, and zero/solve checks must list EVERY real
solution (unless there are infinitely many). Exit code 1 when a check fails.

Term syntax = the ASCII syntax of src/core/calc/expr.ts: 2x^2 - 3, sqrt(x), root(x, 3), exp(x), e^x, ln(x),
lg(x), log(x) (base 10), log_(2)(x), sin/cos/tan/arcsin/arccos/arctan, abs(x) or |x|, pi, e, inf.
"""

import json
import re
import sys

import sympy as sp
from sympy.parsing.sympy_parser import convert_xor, implicit_multiplication_application, parse_expr, standard_transformations

TRANSFORMS = standard_transformations + (implicit_multiplication_application, convert_xor)


def local_dict(var):
    return {
        var.name: var,
        "e": sp.E,
        "pi": sp.pi,
        "inf": sp.oo,
        "ln": sp.log,
        "lg": lambda a: sp.log(a, 10),
        "log": lambda a, b=10: sp.log(a, b),
        "LOGB": lambda b, a: sp.log(a, b),
        "exp": sp.exp,
        "sqrt": sp.sqrt,
        "root": lambda a, n: sp.real_root(a, n),
        "abs": sp.Abs,
        "Abs": sp.Abs,
        "arcsin": sp.asin,
        "arccos": sp.acos,
        "arctan": sp.atan,
        "sin": sp.sin,
        "cos": sp.cos,
        "tan": sp.tan,
    }


def term(src, var):
    s = src.strip().replace("−", "-").replace("·", "*")
    # log_(b)(x) and log_b(x) → LOGB(b, x)
    s = re.sub(r"log_\(([^()]*)\)\s*\(", r"LOGB((\1), ", s)
    s = re.sub(r"log_(\w+)\s*\(", r"LOGB((\1), ", s)
    # |x| → Abs(x) (no nesting)
    s = re.sub(r"\|([^|]+)\|", r"Abs(\1)", s)
    expr = parse_expr(s, local_dict=local_dict(var), transformations=TRANSFORMS)
    # Decimals as exact fractions (-0.5 → -1/2): with floats sympy solves numerically and a double zero can split.
    expr = sp.nsimplify(expr, rational=True)
    other = {str(f) for f in expr.free_symbols} - {var.name}
    if other:
        raise ValueError(f'"{src}" uses {", ".join(sorted(other))} (only {var.name})')
    return expr


def num(expr, prec=30):
    return complex(sp.N(expr, prec))


def same_number(a, b, tol=None):
    """a: exact sympy value, b: float reference (or exact)."""
    try:
        av = num(a)
        bv = num(b) if isinstance(b, sp.Basic) else complex(b)
    except (TypeError, ValueError):
        return False
    if abs(av.imag) > 1e-12 or abs(bv.imag) > 1e-12:
        return False
    if tol:
        return abs(av.real - bv.real) <= tol * (1 + 1e-9) + 1e-12
    return abs(av.real - bv.real) <= 1e-9 * max(1.0, abs(av.real), abs(bv.real))


def same_term(a, b):
    d = sp.simplify(a - b)
    if d == 0:
        return True
    # Numeric fallback (sympy cannot always simplify to 0): 7 points where both are real.
    hits = 0
    for t in [-2.37, -1.13, -0.41, 0.29, 0.83, 1.61, 2.44, 3.17, 4.73]:
        try:
            v = complex(sp.N(d.subs(list(d.free_symbols)[0], t) if d.free_symbols else d, 20))
        except (TypeError, ValueError, ZeroDivisionError):
            continue
        if v != v or abs(v.imag) > 1e-9:  # NaN or complex: outside the domain
            continue
        if abs(v.real) > 1e-9:
            return False
        hits += 1
    return hits >= 3


class Task:
    def __init__(self, t):
        self.id = t.get("key") or t.get("id") or "?"
        self.p = t["payload"]
        self.var = sp.Symbol(self.p.get("variable", "x"), real=True)
        self.problems = []
        self.warnings = []
        self.covered = set()

    def final(self, i):
        finals = self.p.get("final", [])
        if i is None or not isinstance(i, int) or i < 0 or i >= len(finals):
            raise ValueError(f"final {i} does not exist")
        self.covered.add(i)
        f = finals[i]
        if "expr" in f and f["expr"] is not None:
            e = term(f["expr"], self.var)
            # A term without the variable (sqrt(2), pi/2) is a number, as in core/calc/finals.ts.
            return ("value" if not e.free_symbols else "expr", e, f.get("tolerance"))
        return ("value", f["value"], f.get("tolerance"))

    def target(self, c, at):
        if c.get("value") is not None:
            return ("value", c["value"], None)
        return self.final(c.get("final"))

    def check(self, at, c):
        x = self.var
        kind = c.get("kind")
        if kind == "value":
            got = term(c["expr"], x)
            k, want, tol = self.target(c, at)
            want_v = want if k == "value" else want
            if not same_number(got, want_v, tol):
                return f"{c['expr']} = {sp.N(got, 12)}, not {want}"
        elif kind in ("root", "solve"):
            f = term(c["f"], x) if kind == "root" else term(c["lhs"], x) - term(c["rhs"], x)
            values = []
            for i in c.get("final", []):
                k, v, tol = self.final(i)
                if k != "value":
                    return f"final {i} is a term, not a number"
                values.append((i, v, tol))
            if not values:
                return "no finals named"
            sols = sp.solveset(sp.Eq(f, 0), x, domain=sp.S.Reals)
            if isinstance(sols, sp.FiniteSet):
                exact = list(sols)
                for i, v, tol in values:
                    if not any(same_number(s, v, tol) for s in exact):
                        return f"{v} (final {i}) is no solution; solutions: {', '.join(str(s) for s in exact) or 'none'}"
                missing = [s for s in exact if not any(same_number(s, v, tol) for _, v, tol in values)]
                if missing:
                    return f"solutions missing in the finals: {', '.join(str(s) for s in missing)}"
            else:
                # Infinitely many or unsolved: check the listed values only.
                self.warnings.append(f"check {at} {kind}: solution set {sols} not finite; only the listed values were checked")
                for i, v, tol in values:
                    val = complex(sp.N(f.subs(x, v), 20))
                    if abs(val) > (1e-6 if tol else 1e-9) * max(1.0, abs(float(sp.N(v)))):
                        return f"{v} (final {i}) is no solution: value {val.real:.3g}"
        elif kind == "derivative":
            f = term(c["f"], x)
            df = term(c["df"], x) if c.get("df") else self._term_final(c.get("final"))
            if not same_term(sp.diff(f, x), df):
                return f"the derivative of {c['f']} is {sp.simplify(sp.diff(f, x))}, not {df}"
        elif kind == "antiderivative":
            f = term(c["f"], x)
            F = term(c["F"], x) if c.get("F") else self._term_final(c.get("final"))
            if not same_term(sp.diff(F, x), f):
                return f"d/dx of {F} is {sp.simplify(sp.diff(F, x))}, not {c['f']}"
        elif kind == "integral":
            f = term(c["f"], x)
            a = term(c["a"], x)
            b = term(c["b"], x)
            k, want, tol = self.target(c, at)
            if k != "value":
                return "the target is a term, not a number"
            try:
                got = sp.integrate(f, (x, a, b))
                if got.has(sp.Integral):
                    raise ValueError("no closed form")
            except Exception:  # noqa: BLE001 - fall back to numeric quadrature
                got = sp.Integral(f, (x, a, b)).evalf(30)
            if not same_number(got, want, tol):
                return f"the integral is {sp.N(got, 12)}, not {want}"
        elif kind == "limit":
            f = term(c["f"], x)
            at_s = c["at"].strip()
            point = sp.oo if at_s in ("inf", "+inf") else -sp.oo if at_s == "-inf" else term(at_s, x)
            side = {"left": "-", "right": "+"}.get(c.get("side"), "+-")
            if point in (sp.oo, -sp.oo):
                side = "-" if point == sp.oo else "+"
            got = sp.limit(f, x, point, dir=side)
            if c.get("diverges"):
                want = sp.oo if c["diverges"] == "+inf" else -sp.oo
                if got != want:
                    return f"the limit is {got}, not {want}"
            else:
                k, want, tol = self.target(c, at)
                if k != "value":
                    return "the target is a term, not a number"
                if got in (sp.oo, -sp.oo, sp.zoo, sp.nan) or not same_number(got, want, tol):
                    return f"the limit is {got}, not {want}"
        elif kind == "equal":
            a = term(c["a"], x)
            b = term(c["b"], x) if c.get("b") else self._term_final(c.get("final"))
            if not same_term(a, b):
                return f"{a} and {b} differ"
        else:
            return f"unknown kind {kind}"
        return None

    def _term_final(self, i):
        k, v, _ = self.final(i)
        if k != "expr":
            raise ValueError(f"final {i} is a number, not a term")
        return v

    def run(self):
        finals = self.p.get("final", [])
        for i, f in enumerate(finals):
            try:
                if f.get("expr") is not None:
                    term(f["expr"], self.var)
            except Exception as ex:  # noqa: BLE001
                self.problems.append(f"final {i} ({f.get('label')}): {ex}")
        checks = self.p.get("checks") or []
        if not checks:
            self.warnings.append("no checks: the reference is not verified")
        for at, c in enumerate(checks):
            try:
                msg = self.check(at, c)
            except Exception as ex:  # noqa: BLE001
                msg = f"{type(ex).__name__}: {ex}"
            if msg:
                self.problems.append(f"check {at} {c.get('kind')}: {msg}")
        # A final that is a term equal to a checked one, or a number in a set with a checked one, still counts.
        for i, f in enumerate(finals):
            if i not in self.covered:
                self.warnings.append(f"final {i} ({f.get('label')}) is not covered by any check")


def main(paths):
    bad = 0
    for path in paths:
        with open(path, encoding="utf-8") as fh:
            pack = json.load(fh)
        tasks = [t for t in pack.get("tasks", []) if t.get("type") == "calc"]
        print(f"== {path}: {len(tasks)} calc task(s)")
        for t in tasks:
            if not isinstance(t.get("payload"), dict):
                print(f"   {t.get('key', '?')}: PROBLEM no payload")
                bad += 1
                continue
            task = Task(t)
            task.run()
            status = "OK" if not task.problems else "PROBLEM"
            print(f"   {task.id}: {status}")
            for m in task.problems:
                print(f"     PROBLEM {m}")
            for m in task.warnings:
                print(f"     warning {m}")
            bad += bool(task.problems)
    print(f"\n{'OK' if not bad else f'{bad} task(s) with problems'}")
    return 1 if bad else 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1:]))
