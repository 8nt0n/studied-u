// Bundled by scripts/quiz-check.mjs and scripts/pack-check.mjs (plan §15.7 step 4): loads each html quiz in headless
// Chrome exactly as the plugin shows it (images inlined, CSP + theme + SU kit from src/core/html, a sandboxed srcdoc
// iframe of the task's size), plays SU.selfTest() (a perfect run through the real UI) and reports script errors,
// CSP violations, network requests and the result messages. Screenshots (start, end, boxes revealed) for review.

import "./node-window";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { inlineQuizFiles } from "../src/core/html/assets";
import { wrapQuiz } from "../src/core/html/kit";
import { parseHtmlResult, type HtmlResult } from "../src/ui/tasks/model";

export interface QuizInput {
  /** Absolute path of the .html file. */
  file: string;
  /** The task's statIds: every item must rate one of them. */
  statIds?: string[];
  /** Shown in the report ("<pack>/<key>"). */
  label?: string;
}

export interface CheckInput {
  quizzes: QuizInput[];
  /** Folder for screenshots (start, end, debug); none when unset. */
  shots?: string;
  /** The iframe of HtmlTask.svelte: 900×620 minus its 2 px border. */
  width?: number;
  height?: number;
  /** Repo root (for dist/styles.css, the SU Inter font). */
  root: string;
}

export interface CheckOutput {
  ok: boolean;
  text: string;
}

interface SelfTestReport {
  ok: boolean;
  failure: string | null;
  correct: number;
  total: number;
  done: boolean;
  items: { stat: string; correct: boolean }[];
  errors: string[];
  violations: string[];
}

const CHROME = process.env.SU_CHROME || "google-chrome";

export async function run(input: CheckInput): Promise<CheckOutput> {
  const width = input.width ?? 896;
  const height = input.height ?? 616;
  const tmp = mkdtempSync(path.join(tmpdir(), "su-quiz-"));
  const fontCss = suInterCss(input.root);
  const out: string[] = [];
  let ok = true;
  let chrome: Chrome | null = null;
  try {
    chrome = await Chrome.launch(path.join(tmp, "profile"), width, height);
    if (input.shots) mkdirSync(input.shots, { recursive: true });
    for (const [n, q] of input.quizzes.entries()) {
      const name = q.label ?? path.basename(q.file);
      const lines: string[] = [];
      const problems: string[] = [];
      const warnings: string[] = [];
      try {
        const raw = readFileSync(q.file, "utf8");
        const html = await inlineQuizFiles(raw, path.basename(q.file), async (rel) => {
          const abs = path.join(path.dirname(q.file), rel);
          return existsSync(abs) ? new Uint8Array(readFileSync(abs)) : null;
        });
        const page = path.join(tmp, `check-${n}.html`);
        writeFileSync(page, wrapperPage(wrapQuiz(html, { seed: `check|${name}`, fontCss }), width, height));
        const shot = (kind: string) => (input.shots ? path.join(input.shots, `${String(n + 1).padStart(2, "0")}-${slug(name)}-${kind}.png`) : null);
        const r = await chrome.check(pathToFileURL(page).href, shot);
        problems.push(...r.problems);
        const rep = r.report;
        if (!rep) problems.push("no self-test report (does the quiz load the kit and call SU.onSelfTest?)");
        else {
          if (rep.failure) problems.push(rep.failure);
          for (const e of rep.errors) problems.push(`script error: ${e}`);
          for (const v of rep.violations) problems.push(`CSP blocked ${v}`);
          if (!rep.total) problems.push("the perfect run answered nothing");
          else if (rep.correct !== rep.total) problems.push(`the perfect run scores ${rep.correct}/${rep.total}`);
          if (rep.total && !rep.done) problems.push("the perfect run does not finish the quiz (SU.total / SU.done)");
          const last: HtmlResult | null = parseHtmlResult(r.messages.at(-1));
          if (!last) problems.push("the app gets no result message");
          else if (last.correct !== rep.correct || last.total !== rep.total) problems.push(`last message ${last.correct}/${last.total} ≠ report ${rep.correct}/${rep.total}`);
          const unrated = rep.items.filter((i) => !i.stat).length;
          if (unrated) warnings.push(`${unrated} item(s) rate no stat`);
          if (q.statIds) {
            const foreign = [...new Set(rep.items.map((i) => i.stat).filter((s) => s && !q.statIds!.includes(s)))];
            if (foreign.length) problems.push(`items rate stats the task does not list: ${foreign.join(", ")}`);
            const silent = q.statIds.filter((s) => !rep.items.some((i) => i.stat === s));
            if (silent.length) warnings.push(`no item rates ${silent.join(", ")} (they get the overall score)`);
          }
          const per = new Map<string, number>();
          for (const i of rep.items) per.set(i.stat || "(none)", (per.get(i.stat || "(none)") ?? 0) + 1);
          lines.push(`   ${rep.correct}/${rep.total} items · stats ${[...per].map(([s, c]) => `${s}×${c}`).join(", ")} · ${r.messages.length} messages · ${Math.round(r.ms)} ms`);
        }
        if (r.shots.length) lines.push(`   shots: ${r.shots.join(" ")}`);
      } catch (e) {
        problems.push(`check failed: ${(e as Error).message}`);
      }
      ok &&= !problems.length;
      out.push(`${problems.length ? "PROBLEM" : "OK"} ${name}`, ...lines, ...problems.map((p) => `   PROBLEM ${p}`), ...warnings.map((w) => `   warning ${w}`));
    }
  } finally {
    chrome?.close();
    rmSync(tmp, { recursive: true, force: true });
  }
  return { ok, text: out.join("\n") };
}

const slug = (s: string) => s.replace(/\.html?$/i, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "quiz";

/** SU Inter 400/600/700 from the built stylesheet (fonts are data: URLs there), so screenshots look like the tablet. */
function suInterCss(root: string): string {
  const file = path.join(root, "dist", "styles.css");
  if (!existsSync(file)) return "";
  const css = readFileSync(file, "utf8");
  return (css.match(/@font-face\{[^}]*\}/g) ?? []).filter((r) => /font-family:\s*"?SU Inter"?/.test(r) && /font-weight:\s*(400|600|700)\b/.test(r)).join("\n");
}

/** The parent page: like HtmlTask.svelte, a sandboxed srcdoc iframe; records the quiz's messages. */
function wrapperPage(srcdoc: string, width: number, height: number): string {
  const attr = srcdoc.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#000}iframe{display:block;border:0;width:${width}px;height:${height}px}</style></head><body><iframe id="q" sandbox="allow-scripts" srcdoc="${attr}"></iframe><script>
window.__su = { messages: [], report: null };
addEventListener("message", function (e) {
  if (e.source !== document.getElementById("q").contentWindow) return;
  if (e.data && e.data.type === "studiedu:selftest") window.__su.report = e.data.report;
  else window.__su.messages.push(e.data);
});
</script></body></html>`;
}

interface PageResult {
  problems: string[];
  report: SelfTestReport | null;
  messages: unknown[];
  shots: string[];
  ms: number;
}

/** Headless Chrome over the DevTools protocol (Node's own WebSocket). */
class Chrome {
  private id = 0;
  private readonly pending = new Map<number, { res: (v: Record<string, unknown>) => void; rej: (e: Error) => void }>();
  private readonly handlers = new Map<string, ((p: Record<string, unknown>) => void)[]>();

  private constructor(
    private readonly proc: ChildProcess,
    private readonly ws: WebSocket,
    private readonly width: number,
    private readonly height: number,
  ) {
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data)) as { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message: string } };
      if (m.id !== undefined) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p?.rej(new Error(m.error.message));
        else p?.res(m.result ?? {});
      } else if (m.method) for (const h of this.handlers.get(m.method) ?? []) h(m.params ?? {});
    });
  }

  static async launch(profile: string, width: number, height: number): Promise<Chrome> {
    const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--mute-audio", "--hide-scrollbars", "--force-device-scale-factor=1", `--window-size=${width},${height}`, "about:blank"];
    const proc = spawn(CHROME, args, { stdio: ["ignore", "ignore", "pipe"] });
    const browserWs = await new Promise<string>((resolve, reject) => {
      let err = "";
      const timer = setTimeout(() => reject(new Error(`${CHROME} did not start: ${err.slice(-300)}`)), 20000);
      proc.on("error", (e) => reject(new Error(`cannot run ${CHROME} (SU_CHROME): ${e.message}`)));
      proc.stderr!.on("data", (d: Buffer) => {
        err += d.toString();
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]!);
        }
      });
    });
    const port = new URL(browserWs).port;
    const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
    const target = list.find((t) => t.type === "page");
    if (!target) throw new Error("headless Chrome has no page");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise<void>((res, rej) => {
      ws.addEventListener("open", () => res());
      ws.addEventListener("error", () => rej(new Error("cannot connect to headless Chrome")));
    });
    const c = new Chrome(proc, ws, width, height);
    for (const d of ["Page", "Runtime", "Network", "Log"]) await c.send(`${d}.enable`);
    await c.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    return c;
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }

  private on(method: string, fn: (p: Record<string, unknown>) => void): () => void {
    const list = this.handlers.get(method) ?? [];
    list.push(fn);
    this.handlers.set(method, list);
    return () => list.splice(list.indexOf(fn), 1);
  }

  private async evaluate<T>(expression: string): Promise<T> {
    const r = (await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })) as { result: { value: T }; exceptionDetails?: { text: string } };
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  }

  private async load(url: string): Promise<void> {
    const loaded = new Promise<void>((res) => {
      const off = this.on("Page.loadEventFired", () => {
        off();
        res();
      });
    });
    await this.send("Page.navigate", { url });
    await loaded;
    await new Promise((r) => setTimeout(r, 400)); // fonts, image decoding, first layout
  }

  private async shot(file: string | null, shots: string[]): Promise<void> {
    if (!file) return;
    const r = (await this.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: this.width, height: this.height, scale: 1 } })) as { data: string };
    writeFileSync(file, Buffer.from(r.data, "base64"));
    shots.push(file);
  }

  async check(url: string, shotFile: (kind: string) => string | null): Promise<PageResult> {
    const problems: string[] = [];
    const shots: string[] = [];
    const offs = [
      this.on("Runtime.exceptionThrown", (p) => problems.push(`exception: ${String((p.exceptionDetails as { text?: string; exception?: { description?: string } })?.exception?.description ?? (p.exceptionDetails as { text?: string })?.text).split("\n")[0]}`)),
      this.on("Runtime.consoleAPICalled", (p) => {
        if (p.type === "error" || p.type === "assert") problems.push(`console.${String(p.type)}: ${((p.args as { value?: unknown; description?: string }[]) ?? []).map((a) => String(a.value ?? a.description ?? "")).join(" ").slice(0, 200)}`);
      }),
      this.on("Log.entryAdded", (p) => {
        const e = p.entry as { level: string; text: string; url?: string };
        if (e.level === "error" && !/favicon/.test(e.url ?? "")) problems.push(`browser: ${e.text.slice(0, 200)}`);
      }),
      this.on("Network.requestWillBeSent", (p) => {
        const u = String((p.request as { url: string }).url);
        if (!/^(data:|about:|file:.*\/check-\d+\.html$)/.test(u)) problems.push(`network request: ${u.slice(0, 120)}`);
      }),
    ];
    const t0 = performance.now();
    try {
      await this.load(url);
      await this.shot(shotFile("start"), shots);
      await this.evaluate(`document.getElementById("q").contentWindow.postMessage({ type: "studiedu:selftest" }, "*")`);
      const report = await this.evaluate<SelfTestReport | null>(
        `new Promise(function (res) { var n = 0; (function poll() { if (window.__su.report || n++ > 300) res(window.__su.report); else setTimeout(poll, 50); })(); })`,
      );
      const ms = performance.now() - t0;
      await new Promise((r) => setTimeout(r, 250)); // end-of-quiz animation
      await this.shot(shotFile("end"), shots);
      const messages = await this.evaluate<unknown[]>("window.__su.messages");
      if (shotFile("debug")) {
        await this.load(url);
        await this.evaluate(`document.getElementById("q").contentWindow.postMessage({ type: "studiedu:debug" }, "*")`);
        await new Promise((r) => setTimeout(r, 150));
        await this.shot(shotFile("debug"), shots);
      }
      return { problems: [...new Set(problems)], report, messages, shots, ms };
    } finally {
      for (const off of offs) off();
    }
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // already closed
    }
    this.proc.kill();
  }
}
