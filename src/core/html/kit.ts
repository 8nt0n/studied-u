// The quiz kit (plan §15.5). Every html task runs in a sandboxed iframe (allow-scripts, no same-origin) and gets, at
// the very top of its document: a Content-Security-Policy without any network, the app's theme (CSS variables, base
// styles, the SU Inter font when the caller passes it) and the `window.SU` script. Pure string work, so the PC check
// (scripts/quiz-check-entry.ts) wraps a quiz exactly like the plugin does.
//
// SU in a quiz (templates in packs/templates/):
//   SU.total(n)                  number of items the quiz will ask (so 3/10 is right before the end)
//   SU.item(statId, correct, key) one answered item; the same key again is ignored (the first try counts)
//   SU.done()                    the quiz is finished (also automatic once `total` items are answered)
//   SU.data(id = "su-data")      the quiz's JSON block <script type="application/json" id="su-data">
//   SU.random(), SU.shuffle(list) seeded by the session and task: the same run shows the same order
//   SU.norm, SU.matches(typed, answers), SU.number(text), SU.close(a, b, tol), SU.esc, SU.math(text), SU.el(…)
//   SU.onSelfTest(fn)            a perfect run through the real UI (SU.tap, SU.drag, SU.type), used by the PC check
// Every answer posts {type: "studiedu:result", correct, total, done, items: [{stat, correct}]} to the app.

/** No network at all: inline scripts and styles, images, fonts and audio only as data: URLs. */
export const QUIZ_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "media-src data:",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

export const KIT_VERSION = 1;

/**
 * The app's tokens (src/ui/tokens.css) plus base styles; a quiz's own CSS comes later and wins. The last rule
 * (beta.7) is the phone layout: in a frame up to 700 px wide the templates' side-by-side `.main` (graph, hotspot,
 * occlusion) stacks, picture on top, and 3–4 sort groups sit in a grid, two per row, rows of equal height (a full group scrolls, it doesn't push the next row out). Sort shows one card at a time there (the
 * next one, full width) so the groups keep their room: a pool of long sentences used to hide cards in a small scroll
 * box and push the groups out of the frame. `!important` and specific selectors because they must win over the
 * quiz's own CSS, also in packs that were delivered before. Chips are rounded rectangles, not 999 px pills: a
 * wrapped line ran over a pill's round ends.
 */
export const KIT_CSS = String.raw`:root{--su-bg:#000;--su-panel:#0d1117;--su-card:#151b23;--su-card-2:#1d2530;--su-border:#464646;--su-text:#fff;--su-muted:#9a9a9a;--su-accent:#5ad933;--su-ok:#4bd36f;--su-ok-bg:#0d3a1c;--su-bad:#e5484d;--su-bad-bg:#3d1214;--su-blue:#0073f7;--su-warn:#fbbf00;--su-purple:#bf30ea;--su-font:"SU Inter",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--su-mono:ui-monospace,"Cascadia Mono","Roboto Mono",Menlo,monospace;--su-radius:12px;--su-touch:52px;color-scheme:dark}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;height:100%}
body{background:var(--su-panel);color:var(--su-text);font-family:var(--su-font);font-size:20px;line-height:1.35;-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent;overflow:hidden}
button,input,select,textarea{font:inherit;color:inherit}
.su-quiz{display:flex;flex-direction:column;height:100%;padding:18px 22px;gap:14px}
.su-quiz p,.su-quiz h1,.su-quiz h2,.su-quiz h3{margin:0}
.su-top{display:flex;align-items:baseline;justify-content:space-between;gap:16px;flex:none}
.su-title{font-size:24px;font-weight:700;margin:0}
.su-progress{font-size:17px;font-weight:600;color:var(--su-muted);white-space:nowrap}
.su-prompt{font-size:21px;font-weight:600;margin:0}
.su-muted{color:var(--su-muted)}
.su-btn{min-height:var(--su-touch);min-width:var(--su-touch);padding:8px 20px;border-radius:10px;border:2px solid var(--su-border);background:var(--su-card);color:var(--su-text);font-size:19px;font-weight:600;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none}
.su-btn:active{transform:scale(.97)}
.su-btn.su-primary{background:var(--su-accent);border-color:var(--su-accent);color:#000}
.su-btn.su-chosen{border-color:var(--su-blue);background:#0b2a52}
.su-btn:disabled{opacity:.45;cursor:default;transform:none}
.su-ok{border-color:var(--su-ok)!important;background:var(--su-ok-bg)!important;color:var(--su-text)}
.su-bad{border-color:var(--su-bad)!important;background:var(--su-bad-bg)!important;color:var(--su-text)}
.su-input{min-height:var(--su-touch);padding:6px 14px;border-radius:10px;border:2px solid var(--su-border);background:#000;color:var(--su-text);font-size:20px;outline:none}
.su-input:focus{border-color:var(--su-blue)}
.su-feedback{min-height:28px;font-size:18px}
.su-feedback.su-good{color:var(--su-ok)}
.su-feedback.su-wrong{color:var(--su-bad)}
.su-chip{display:inline-flex;align-items:center;max-width:100%;overflow-wrap:anywhere;min-height:var(--su-touch);padding:6px 16px;border-radius:calc(var(--su-touch) / 2);border:2px solid var(--su-border);background:var(--su-card);font-size:18px;font-weight:600;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}
.su-end{font-size:20px;font-weight:700}
sup,sub{font-size:.7em;line-height:0}
@media (max-width:700px){.su-quiz>.main{flex-direction:column!important}.su-quiz>.main>.side{width:auto!important;flex:none!important;max-height:48%;overflow:auto}.su-quiz>.main>.area,.su-quiz>.main>.plot{flex:1 1 0!important;min-height:0!important;width:auto!important}.su-quiz .groups:has(>.group:nth-child(3)){display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:minmax(0,1fr)}.su-quiz .groups:has(>.group:nth-child(3))>.group{min-height:0}.su-quiz .groups>.group:nth-child(3):last-child{grid-column:span 2}.su-quiz:has(>.groups)>.pool{flex:none;max-height:none;min-height:0;overflow:visible;padding:0}.su-quiz:has(>.groups)>.pool>.su-chip:not(:first-child){display:none}.su-quiz:has(>.groups)>.pool>.su-chip{width:100%;justify-content:center;text-align:center;min-height:64px;font-size:20px}.su-quiz>.groups .slot>.su-chip{font-size:15px;min-height:0;padding:4px 10px;touch-action:pan-y}.su-quiz>.groups .group h2{font-size:17px;padding:8px}}
`;

/** `window.SU`. Plain ES2017 inside a String.raw: no backticks, no dollar-brace, no closing script tag. */
const KIT_JS = String.raw`(function (seed) {
  "use strict";
  if (window.SU && window.SU.version) return;
  var errors = [];
  var violations = [];
  var items = [];
  var seen = {};
  var listeners = [];
  var declared = 0;
  var finished = false;
  var selfTestFn = null;
  var own = Object.prototype.hasOwnProperty;
  var SU = { version: 1, seed: String(seed), fast: false, errors: errors, violations: violations };
  window.SU = SU;

  window.addEventListener("error", function (e) { errors.push(String((e && e.message) || "error")); });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e && e.reason;
    errors.push("unhandled rejection: " + String((r && r.message) || r));
  });
  document.addEventListener("securitypolicyviolation", function (e) {
    violations.push(String(e.violatedDirective) + (e.blockedURI ? " " + e.blockedURI : ""));
  });

  // ---- seeded random (FNV-1a hash of the seed, mulberry32) ----
  var state = 2166136261;
  for (var i = 0; i < SU.seed.length; i++) { state ^= SU.seed.charCodeAt(i); state = Math.imul(state, 16777619) >>> 0; }
  SU.random = function () {
    state = (state + 0x6d2b79f5) >>> 0;
    var t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  SU.shuffle = function (list) {
    var a = Array.prototype.slice.call(list);
    for (var k = a.length - 1; k > 0; k--) {
      var j = Math.floor(SU.random() * (k + 1));
      var t = a[k]; a[k] = a[j]; a[j] = t;
    }
    return a;
  };

  SU.data = function (id) {
    var el = document.getElementById(id || "su-data");
    if (!el) throw new Error("SU.data: no JSON block with id " + (id || "su-data"));
    return JSON.parse(el.textContent || "null");
  };

  // ---- results ----
  function snapshot() {
    var c = 0, list = [];
    for (var k = 0; k < items.length; k++) {
      if (items[k].correct) c++;
      list.push({ stat: items[k].stat, correct: items[k].correct });
    }
    return { correct: c, total: Math.max(declared, items.length), done: finished, items: list };
  }
  function post() {
    var r = snapshot();
    if (!r.total) return;
    try {
      window.parent.postMessage({ type: "studiedu:result", correct: r.correct, total: r.total, done: r.done, items: r.items }, "*");
    } catch (e) { errors.push("postMessage: " + ((e && e.message) || e)); }
    for (var k = 0; k < listeners.length; k++) {
      try { listeners[k](r); } catch (e) { errors.push("SU.onChange: " + ((e && e.message) || e)); }
    }
  }
  SU.total = function (n) { declared = Math.max(0, Math.floor(Number(n)) || 0); };
  SU.item = function (stat, correct, key) {
    if (finished) return false;
    var k = key === undefined || key === null ? "#" + items.length : String(key);
    if (own.call(seen, k)) return false;
    seen[k] = true;
    items.push({ stat: stat === undefined || stat === null ? "" : String(stat), correct: correct === true });
    if (declared && items.length >= declared) finished = true;
    post();
    return true;
  };
  SU.answered = function (key) { return own.call(seen, String(key)); };
  SU.done = function () {
    // Nothing asked yet: nothing to finish (a quiz that declared a total and gives up scores 0).
    if (!items.length && !declared) return;
    finished = true;
    post();
  };
  SU.result = snapshot;
  SU.onChange = function (fn) { listeners.push(fn); };

  // ---- text and numbers ----
  SU.esc = function (s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  SU.norm = function (s) {
    return String(s === undefined || s === null ? "" : s).normalize("NFC").toLowerCase()
      .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .replace(/[„“”"'‚‘’«»]/g, "")
      .replace(/[-‐‑–—_\/]/g, " ")
      .replace(/[.,;:!?()[\]{}]/g, " ")
      .replace(/\s+/g, " ").trim();
  };
  function lev1(a, b) {
    // true when a and b differ by at most one insertion, deletion, substitution or swap of neighbours
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    var x = 0;
    while (x < a.length && x < b.length && a[x] === b[x]) x++;
    if (a.length === b.length) {
      if (a.slice(x + 1) === b.slice(x + 1)) return true;
      return a[x] === b[x + 1] && a[x + 1] === b[x] && a.slice(x + 2) === b.slice(x + 2);
    }
    return a.length > b.length ? a.slice(x + 1) === b.slice(x) : a.slice(x) === b.slice(x + 1);
  }
  SU.matches = function (typed, answers) {
    var t = SU.norm(typed);
    if (!t) return false;
    var list = Array.isArray(answers) ? answers : [answers];
    for (var k = 0; k < list.length; k++) {
      var a = SU.norm(list[k]);
      if (a === t) return true;
      if (a.length >= 6 && lev1(a, t)) return true;
    }
    return false;
  };
  function plain(x) {
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(x)) x = x.replace(/\./g, "");
    if (!/^-?(\d+([.,]\d*)?|[.,]\d+)$/.test(x)) return NaN;
    return parseFloat(x.replace(",", "."));
  }
  SU.number = function (text) {
    var s = String(text === undefined || text === null ? "" : text).replace(/[−–]/g, "-").replace(/\s+/g, "");
    s = s.replace(/^[A-Za-z][\w′']*(\([^()]*\))?(=|≈)/, "");
    s = s.replace(/[A-Za-zÄÖÜäöüß€%°µ²³\/]+$/, "");
    var frac = /^(-?[\d.,]+)\/(-?[\d.,]+)$/.exec(s);
    if (frac) {
      var d = plain(frac[2]);
      return d ? plain(frac[1]) / d : NaN;
    }
    return plain(s);
  };
  SU.close = function (a, b, tol) {
    if (typeof a !== "number" || isNaN(a)) return false;
    return Math.abs(a - b) <= (tol ? tol * (1 + 1e-9) : 1e-9 * Math.max(1, Math.abs(b)));
  };
  SU.math = function (s) {
    var h = SU.esc(s)
      .replace(/\+-|±/g, "±").replace(/-&gt;|=&gt;/g, "⇒").replace(/&lt;=/g, "≤").replace(/&gt;=/g, "≥").replace(/!=/g, "≠")
      .replace(/\bsqrt\b/g, "√").replace(/\bpi\b/g, "π").replace(/\binf(inity)?\b/g, "∞").replace(/\*/g, "·");
    h = h.replace(/\^\{([^{}]*)\}/g, "<sup>$1</sup>").replace(/\^(-?[\w.,′]+)/g, "<sup>$1</sup>");
    h = h.replace(/_\{([^{}]*)\}/g, "<sub>$1</sub>").replace(/_(\w+)/g, "<sub>$1</sub>");
    return h.replace(/-/g, "−");
  };

  // ---- DOM ----
  SU.el = function (tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!own.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === undefined || v === null || v === false) continue;
        if (k === "text") el.textContent = String(v);
        else if (k === "html") el.innerHTML = String(v);
        else if (k === "class") el.className = String(v);
        else if (k === "style" && typeof v === "object") { for (var p in v) if (own.call(v, p)) el.style[p] = v[p]; }
        else if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? "" : String(v));
      }
    }
    if (kids !== undefined && kids !== null) {
      (Array.isArray(kids) ? kids : [kids]).forEach(function (c) {
        if (c === undefined || c === null || c === false) return;
        el.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
      });
    }
    return el;
  };
  SU.wait = function (ms) { return new Promise(function (r) { setTimeout(r, SU.fast ? 0 : ms || 0); }); };

  // ---- self-test: a perfect run through the real UI ----
  function find(el) {
    var node = typeof el === "string" ? document.querySelector(el) : el;
    if (!node) throw new Error("SU self-test: " + el + " not found");
    return node;
  }
  function point(node, fx, fy) {
    var r = node.getBoundingClientRect();
    return { x: r.left + r.width * (fx === undefined ? 0.5 : fx), y: r.top + r.height * (fy === undefined ? 0.5 : fy) };
  }
  function pointer(type, node, at, buttons) {
    node.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: at.x, clientY: at.y, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, buttons: buttons }));
  }
  SU.tap = function (el, fx, fy) {
    var node = find(el);
    var at = point(node, fx, fy);
    node.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0 }));
    return SU.wait(0);
  };
  SU.drag = function (el, target) {
    var node = find(el);
    var to = point(find(target));
    var from = point(node);
    pointer("pointerdown", node, from, 1);
    for (var k = 1; k <= 6; k++) pointer("pointermove", node, { x: from.x + ((to.x - from.x) * k) / 6, y: from.y + ((to.y - from.y) * k) / 6 }, 1);
    pointer("pointerup", node, to, 0);
    return SU.wait(0);
  };
  SU.type = function (el, text) {
    var node = find(el);
    node.focus();
    node.value = text;
    node.dispatchEvent(new Event("input", { bubbles: true }));
    return SU.wait(0);
  };
  // The PC check (scripts/quiz-check-entry.ts) asks from the parent page; the app never sends these.
  window.addEventListener("message", function (e) {
    if (e.source !== window.parent || !e.data || typeof e.data !== "object") return;
    if (e.data.type === "studiedu:selftest") {
      SU.selfTest().then(function (report) { window.parent.postMessage({ type: "studiedu:selftest", report: report }, "*"); });
    } else if (e.data.type === "studiedu:debug") {
      document.documentElement.classList.add("su-debug");
    }
  });
  SU.onSelfTest = function (fn) { selfTestFn = fn; };
  SU.selfTest = function () {
    SU.fast = true;
    function report(failure) {
      var r = snapshot();
      var ok = !failure && r.total > 0 && r.correct === r.total && r.done && !errors.length && !violations.length;
      return { ok: ok, failure: failure, correct: r.correct, total: r.total, done: r.done, items: r.items, errors: errors.slice(), violations: violations.slice() };
    }
    if (!selfTestFn) return Promise.resolve(report("the quiz registers no SU.onSelfTest"));
    return Promise.resolve()
      .then(function () { return selfTestFn(SU); })
      .then(function () { return report(null); }, function (e) { return report("self-test threw: " + ((e && e.message) || e)); });
  };
})`;

export interface WrapOptions {
  /** Seeds SU.random/SU.shuffle (session id + task id: a resumed run shows the same order). */
  seed?: string;
  /** @font-face rules of SU Inter as data: URLs (the plugin copies them from its own stylesheet). */
  fontCss?: string;
}

/** The kit script for one quiz; the seed goes in as a JSON string with `<` escaped. */
export function kitScript(seed: string): string {
  return `${KIT_JS}(${JSON.stringify(seed).replace(/</g, "\\u003c")});`;
}

/**
 * The quiz as the iframe gets it: CSP meta, theme and kit right after the doctype, before anything of the quiz (the
 * parser puts them into <head>; the quiz's own <html>/<head> tags merge in). A CSP of the quiz itself can only add
 * restrictions.
 */
export function wrapQuiz(html: string, opts: WrapOptions = {}): string {
  const src = html.replace(/^\uFEFF/, "");
  const doctype = /^\s*<!doctype[^>]*>/i.exec(src);
  const rest = doctype ? src.slice(doctype[0].length) : src;
  const css = `${opts.fontCss ?? ""}${KIT_CSS}`.replace(/<\/style/gi, "<\\/style");
  return [
    "<!doctype html>",
    `<meta http-equiv="Content-Security-Policy" content="${QUIZ_CSP}">`,
    `<meta charset="utf-8">`,
    `<style id="su-kit-css">${css}</style>`,
    `<script id="su-kit">${kitScript(opts.seed ?? "studied-u")}</script>`,
    rest,
  ].join("");
}
