// Small expression evaluator for `calc` tasks (plan §15.6, §15.8 P2): reads what a student types into a result field
// (ASCII like `2x^2 - 3`, `sqrt(2)/2`, `2,5`, or LaTeX like `\frac{3}{2}`, `2\sqrt{3}`, `e^{-x}`) and the ASCII terms
// of a task's `checks`, and evaluates them. Not a CAS: numbers, + − · / ^, implicit multiplication, |x|, functions
// (sqrt, root, ln, log, lg, exp, sin, cos, tan, arcsin, arccos, arctan, abs), constants pi and e, variables.

export type Expr =
  | { k: "num"; v: number }
  | { k: "var"; name: string }
  | { k: "neg"; a: Expr }
  | { k: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: Expr; b: Expr }
  | { k: "call"; fn: string; args: Expr[]; base?: Expr };

export type ParseResult = { ok: true; expr: Expr } | { ok: false; error: string };

const FUNCTIONS = new Set(["sqrt", "root", "ln", "log", "lg", "exp", "sin", "cos", "tan", "arcsin", "arccos", "arctan", "abs"]);
const CONSTANTS = new Set(["pi", "e", "inf"]);
/** Longest names first, so "arcsin" wins over "sin" and "sqrt" over a variable s. */
const NAMES = [...FUNCTIONS, ...CONSTANTS].sort((a, b) => b.length - a.length);

const SUPERSCRIPT: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "⁺": "+" };

/** LaTeX and Unicode → the ASCII syntax the tokenizer reads. Exported for tests. */
export function toAscii(input: string): string {
  let s = input.normalize("NFC");
  // Superscript runs: x²³ → x^(23), x⁻¹ → x^(-1).
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, (m) => `^(${[...m].map((c) => SUPERSCRIPT[c]).join("")})`);
  s = s
    .replace(/[−–—‐‑]/g, "-")
    .replace(/[·⋅∙×]/g, "*")
    .replace(/÷/g, "/")
    .replace(/π/g, "pi")
    .replace(/∞/g, "inf")
    .replace(/√/g, "sqrt");
  // LaTeX: sizing and spacing first, then \frac / \sqrt with balanced groups, then the plain commands.
  s = s.replace(/\\(left|right|big|Big|bigg|Bigg)(?![a-zA-Z])\s*/g, "").replace(/\\[,;:! ]|\\quad|\\qquad|~/g, " ");
  s = s.replace(/\\(?:mathrm|text|operatorname|mathit)\{([^{}]*)\}/g, "$1");
  s = latexGroups(s);
  s = s
    .replace(/\\approx(?![a-zA-Z])/g, "≈")
    .replace(/\\log_/g, "log_")
    .replace(/\\(cdot|times|ast)(?![a-zA-Z])/g, "*")
    .replace(/\\div(?![a-zA-Z])/g, "/")
    .replace(/\\infty(?![a-zA-Z])/g, "inf")
    .replace(/\\(pi|ln|lg|log|exp|sin|cos|tan|arcsin|arccos|arctan)(?![a-zA-Z])/g, "$1")
    .replace(/\\(mid|vert|lvert|rvert)(?![a-zA-Z])/g, "|");
  return s;
}

/** One LaTeX argument at `i`: a balanced {group}, a command like \pi, or a single character. */
function latexArg(s: string, i: number): { text: string; end: number } | null {
  while (s[i] === " ") i++;
  if (i >= s.length) return null;
  if (s[i] === "{") {
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      if (s[j] === "{") depth++;
      else if (s[j] === "}" && --depth === 0) return { text: s.slice(i + 1, j), end: j + 1 };
    }
    return null;
  }
  const cmd = /^\\[a-zA-Z]+/.exec(s.slice(i));
  if (cmd) return { text: cmd[0], end: i + cmd[0].length };
  return { text: s[i]!, end: i + 1 };
}

/** \frac{a}{b} → ((a)/(b)), \sqrt[n]{a} → root((a), (n)), \sqrt{a} → sqrt(a), other braces → parentheses. */
function latexGroups(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    const frac = /^\\[dt]?frac(?![a-zA-Z])/.exec(rest);
    if (frac) {
      const a = latexArg(s, i + frac[0].length);
      const b = a && latexArg(s, a.end);
      if (a && b) {
        out += `((${latexGroups(a.text)})/(${latexGroups(b.text)}))`;
        i = b.end;
        continue;
      }
    }
    const sqrt = /^\\sqrt(?![a-zA-Z])\s*/.exec(rest);
    if (sqrt) {
      let j = i + sqrt[0].length;
      let n: string | undefined;
      if (s[j] === "[") {
        const close = s.indexOf("]", j);
        if (close > j) {
          n = s.slice(j + 1, close);
          j = close + 1;
        }
      }
      const a = latexArg(s, j);
      if (a) {
        const inner = latexGroups(a.text);
        out += n === undefined ? `sqrt(${inner})` : `root((${inner}), (${latexGroups(n)}))`;
        i = a.end;
        continue;
      }
    }
    const c = s[i]!;
    out += c === "{" ? "(" : c === "}" ? ")" : c;
    i++;
  }
  return out;
}

type Tok = { t: "num"; v: number; text: string } | { t: "name"; v: string } | { t: "op"; v: string };

/** "2,5" (German decimal comma between digits) and "2.5" are numbers; "1 000" is not joined. */
function tokenize(src: string): Tok[] | string {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^(\d+(?:[.,]\d+)?|[.,]\d+)/.exec(src.slice(i));
    if (num) {
      const text = num[1]!;
      out.push({ t: "num", v: Number(text.replace(",", ".")), text });
      i += text.length;
      continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      // Known names first (longest first: "arcsin" before "sin", "exp" before "e"), then single-letter variables,
      // so "2xy" is 2·x·y and "sinx" is sin(x).
      const name = NAMES.find((n) => src.startsWith(n, i));
      if (name) {
        out.push({ t: "name", v: name });
        i += name.length;
        continue;
      }
      // Subscripted variables: x_1, a_n, x_{12} (braces are parentheses by now: x_(12)).
      const sub = /^_(\(\w+\)|\w)/.exec(src.slice(i + 1));
      out.push({ t: "name", v: sub ? `${c}_${sub[1]!.replace(/[()]/g, "")}` : c });
      i += 1 + (sub ? sub[0].length : 0);
      continue;
    }
    if ("+-*/^()|,_!".includes(c)) {
      out.push({ t: "op", v: c });
      i++;
      continue;
    }
    return `unexpected "${c}"`;
  }
  return out;
}

class Parser {
  private i = 0;
  constructor(private readonly toks: Tok[]) {}

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }

  private isOp(v: string): boolean {
    const t = this.peek();
    return !!t && t.t === "op" && t.v === v;
  }

  private expect(v: string): void {
    if (!this.isOp(v)) throw new Error(`expected "${v}"`);
    this.i++;
  }

  parse(): Expr {
    const e = this.sum();
    if (this.i < this.toks.length) throw new Error(`unexpected "${String(this.toks[this.i]!.v)}"`);
    return e;
  }

  private sum(): Expr {
    let a = this.product();
    for (;;) {
      if (this.isOp("+")) {
        this.i++;
        a = { k: "bin", op: "+", a, b: this.product() };
      } else if (this.isOp("-")) {
        this.i++;
        a = { k: "bin", op: "-", a, b: this.product() };
      } else return a;
    }
  }

  /** Starts a factor (for implicit multiplication): a number, a name or an opening bracket. */
  private startsFactor(): boolean {
    const t = this.peek();
    if (!t) return false;
    if (t.t === "num" || t.t === "name") return true;
    return t.t === "op" && (t.v === "(" || (t.v === "|" && !this.inAbs));
  }

  private inAbs = false;

  private product(): Expr {
    let a = this.unary();
    for (;;) {
      if (this.isOp("*")) {
        this.i++;
        a = { k: "bin", op: "*", a, b: this.unary() };
      } else if (this.isOp("/")) {
        this.i++;
        a = { k: "bin", op: "/", a, b: this.unary() };
      } else if (this.startsFactor()) {
        a = { k: "bin", op: "*", a, b: this.power() };
      } else return a;
    }
  }

  private unary(): Expr {
    if (this.isOp("-")) {
      this.i++;
      return { k: "neg", a: this.unary() };
    }
    if (this.isOp("+")) {
      this.i++;
      return this.unary();
    }
    return this.power();
  }

  private power(): Expr {
    const base = this.postfix();
    if (this.isOp("^")) {
      this.i++;
      // Right-associative; the exponent may carry its own sign: 2^-3, e^{-x}.
      const exp = this.isOp("-") || this.isOp("+") ? this.unary() : this.power();
      return { k: "bin", op: "^", a: base, b: exp };
    }
    return base;
  }

  private postfix(): Expr {
    let e = this.atom();
    while (this.isOp("!")) {
      this.i++;
      e = { k: "call", fn: "fact", args: [e] };
    }
    return e;
  }

  private atom(): Expr {
    const t = this.peek();
    if (!t) throw new Error("unexpected end");
    if (t.t === "num") {
      this.i++;
      return { k: "num", v: t.v };
    }
    if (t.t === "op" && t.v === "(") {
      this.i++;
      const e = this.sum();
      this.expect(")");
      return e;
    }
    if (t.t === "op" && t.v === "|") {
      this.i++;
      const was = this.inAbs;
      this.inAbs = true;
      const e = this.sum();
      this.inAbs = was;
      this.expect("|");
      return { k: "call", fn: "abs", args: [e] };
    }
    if (t.t === "name") {
      this.i++;
      const name = t.v;
      if (name === "pi") return { k: "num", v: Math.PI };
      if (name === "inf") return { k: "num", v: Infinity };
      if (name === "e") return { k: "var", name: "e" };
      if (FUNCTIONS.has(name)) return this.call(name);
      return { k: "var", name };
    }
    throw new Error(`unexpected "${t.v}"`);
  }

  /** sqrt(x), sin x, sin^2(x), log_(2)(8), root(8, 3). */
  private call(fn: string): Expr {
    let base: Expr | undefined;
    if (fn === "log" && this.isOp("_")) {
      this.i++;
      base = this.atom();
    }
    let power: Expr | undefined;
    if (this.isOp("^")) {
      // sin^2(x) = (sin x)^2
      this.i++;
      power = this.atom();
    }
    let args: Expr[];
    if (this.isOp("(")) {
      this.i++;
      args = [this.sum()];
      while (this.isOp(",")) {
        this.i++;
        args.push(this.sum());
      }
      this.expect(")");
    } else {
      // Without brackets the function takes the next factor: sin x, ln 2, sqrt 3 (not "ln 2x" = ln(2)·x).
      args = [this.power()];
    }
    const call: Expr = { k: "call", fn, args, ...(base ? { base } : {}) };
    return power ? { k: "bin", op: "^", a: call, b: power } : call;
  }
}

/** Parses ASCII or LaTeX. Never throws. */
export function parseExpr(input: string): ParseResult {
  const ascii = toAscii(input).trim();
  if (!ascii) return { ok: false, error: "empty" };
  const toks = tokenize(ascii);
  if (typeof toks === "string") return { ok: false, error: toks };
  try {
    return { ok: true, expr: new Parser(toks).parse() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

const fact = (n: number): number => {
  if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
};

/** Real n-th root; odd roots of negative numbers are negative. */
const nthRoot = (x: number, n: number): number => {
  if (!Number.isInteger(n) || n === 0) return Math.pow(x, 1 / n);
  if (x < 0) return n % 2 === 1 || n % 2 === -1 ? -Math.pow(-x, 1 / n) : NaN;
  return Math.pow(x, 1 / n);
};

/** Real power; (−8)^(1/3) = −2 like a calculator, other negative bases with non-integer exponents are NaN. */
function power(a: number, b: number): number {
  if (a >= 0 || Number.isInteger(b)) return Math.pow(a, b);
  for (const q of [3, 5, 7, 9]) {
    const p = Math.round(b * q);
    if (Math.abs(b * q - p) < 1e-9) return p % 2 === 0 ? Math.pow(-a, b) : -Math.pow(-a, b);
  }
  return NaN;
}

/** Value of an expression; unknown variables are NaN. `e` is Euler's number unless `env` sets it. */
export function evaluate(e: Expr, env: Record<string, number> = {}): number {
  switch (e.k) {
    case "num":
      return e.v;
    case "var":
      return env[e.name] ?? (e.name === "e" ? Math.E : NaN);
    case "neg":
      return -evaluate(e.a, env);
    case "bin": {
      const a = evaluate(e.a, env);
      const b = evaluate(e.b, env);
      switch (e.op) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          return b === 0 ? NaN : a / b;
        case "^":
          return power(a, b);
      }
      return NaN;
    }
    case "call": {
      const [x = NaN, y] = e.args.map((a) => evaluate(a, env));
      switch (e.fn) {
        case "sqrt":
          return x < 0 ? NaN : Math.sqrt(x);
        case "root":
          return y === undefined ? Math.sqrt(x) : nthRoot(x, y);
        case "ln":
          return x <= 0 ? NaN : Math.log(x);
        case "lg":
          return x <= 0 ? NaN : Math.log10(x);
        case "log": {
          if (x <= 0) return NaN;
          if (!e.base) return Math.log10(x);
          const b = evaluate(e.base, env);
          return b > 0 && b !== 1 ? Math.log(x) / Math.log(b) : NaN;
        }
        case "exp":
          return Math.exp(x);
        case "sin":
          return Math.sin(x);
        case "cos":
          return Math.cos(x);
        case "tan":
          return Math.tan(x);
        case "arcsin":
          return Math.asin(x);
        case "arccos":
          return Math.acos(x);
        case "arctan":
          return Math.atan(x);
        case "abs":
          return Math.abs(x);
        case "fact":
          return fact(x);
      }
      return NaN;
    }
  }
}

/** Variable names used (without the constant e). */
export function freeVars(e: Expr, out = new Set<string>()): Set<string> {
  switch (e.k) {
    case "var":
      if (e.name !== "e") out.add(e.name);
      break;
    case "neg":
      freeVars(e.a, out);
      break;
    case "bin":
      freeVars(e.a, out);
      freeVars(e.b, out);
      break;
    case "call":
      for (const a of e.args) freeVars(a, out);
      if (e.base) freeVars(e.base, out);
      break;
  }
  return out;
}

/** Points where two terms are compared (avoid 0, ±1 and integers, where wrong terms often agree by chance). */
export const SAMPLE_POINTS = [-2.37, -1.13, -0.41, 0.29, 0.83, 1.61, 2.44, 3.17];

/** Relative closeness for numbers that should be equal. */
export function close(a: number, b: number, rel = 1e-6, abs = 1e-9): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return a === b;
  return Math.abs(a - b) <= Math.max(abs, rel * Math.max(1, Math.abs(a), Math.abs(b)));
}

/**
 * Same function? Both are evaluated at sample points (every free variable gets its own shifted sample); points where
 * the reference is undefined are skipped. Needs at least 3 points that count.
 */
export function sameFunction(a: Expr, b: Expr, rel = 1e-6): boolean {
  const vars = [...new Set([...freeVars(a), ...freeVars(b)])].sort();
  let counted = 0;
  for (let i = 0; i < SAMPLE_POINTS.length; i++) {
    const env: Record<string, number> = {};
    vars.forEach((v, j) => (env[v] = SAMPLE_POINTS[(i + 3 * j) % SAMPLE_POINTS.length]! + 0.07 * j));
    const x = evaluate(a, env);
    const y = evaluate(b, env);
    if (!Number.isFinite(x) && !Number.isFinite(y)) continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (!close(x, y, rel)) return false;
    counted++;
  }
  return counted >= 3;
}

/** ASCII-ish text of an expression, for messages and tests. */
export function show(e: Expr): string {
  switch (e.k) {
    case "num":
      return Number.isFinite(e.v) ? String(Math.round(e.v * 1e9) / 1e9) : e.v > 0 ? "inf" : "-inf";
    case "var":
      return e.name;
    case "neg":
      return `-(${show(e.a)})`;
    case "bin":
      return `(${show(e.a)} ${e.op} ${show(e.b)})`;
    case "call":
      return `${e.fn}${e.base ? `_${show(e.base)}` : ""}(${e.args.map(show).join(", ")})`;
  }
}
