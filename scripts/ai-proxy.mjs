#!/usr/bin/env node
// Dev AI proxy: the emulator talks to 127.0.0.1 (adb reverse), this script adds the real key from .env.local and
// forwards to DeepSeek or Gemini. The key never enters the emulator. No dependencies.
//   node scripts/ai-proxy.mjs [--port 8787] [--max-calls 5]
//   adb reverse tcp:8787 tcp:8787
//   then set the plugin's device setting aiProxyUrl to http://127.0.0.1:8787 (devMode only).
// Routes: POST /deepseek/<path>, POST /gemini/<path>, GET /health (no upstream call). Never logs keys or bodies, only a
// call counter and token usage. Every forwarded request counts, also failures; past --max-calls it answers 429.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : def;
};
const port = Number(arg("--port", "8787"));
const maxCalls = Number(arg("--max-calls", "5"));
const MAX_BODY = 25 * 1024 * 1024;

const env = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const ROUTES = {
  deepseek: {
    host: "https://api.deepseek.com",
    paths: /^\/(beta\/)?chat\/completions$/,
    auth: () => ({ Authorization: `Bearer ${env.DEEPSEEK_API_KEY}` }),
    key: () => env.DEEPSEEK_API_KEY,
  },
  gemini: {
    host: "https://generativelanguage.googleapis.com",
    paths: /^\/v1beta\/models\/[\w.%-]+:generateContent$/,
    auth: () => ({ "x-goog-api-key": env.GEMINI_API_KEY }),
    key: () => env.GEMINI_API_KEY,
  },
};

let calls = 0;
const totals = { in: 0, out: 0, cached: 0 };

function usageOf(text) {
  try {
    const j = JSON.parse(text);
    if (j.usage) return { in: j.usage.prompt_tokens ?? 0, out: j.usage.completion_tokens ?? 0, cached: j.usage.prompt_cache_hit_tokens ?? 0 };
    const u = j.usageMetadata;
    if (u) return { in: u.promptTokenCount ?? 0, out: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), cached: u.cachedContentTokenCount ?? 0 };
  } catch {
    /* not JSON: no usage to print */
  }
  return null;
}

const reply = (res, status, text) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(text);
};

const server = createServer(async (req, res) => {
  try {
    // Loopback only, also against pages in a browser on this PC (DNS rebinding, form posts).
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? "")) return reply(res, 403, '{"error":"bad host"}');
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/health") return reply(res, 200, JSON.stringify({ ok: true, calls, maxCalls }));
    const [, name, ...rest] = url.pathname.split("/");
    const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : null;
    const path = `/${rest.join("/")}`;
    if (req.method !== "POST" || !route || !route.paths.test(path)) return reply(res, 404, '{"error":"not a proxied path"}');
    if (!/^application\/json/i.test(req.headers["content-type"] ?? "")) return reply(res, 415, '{"error":"json only"}');
    if (!route.key()) return reply(res, 500, `{"error":"no ${name} key in .env.local"}`);
    if (calls >= maxCalls) return reply(res, 429, '{"error":{"message":"dev proxy call limit reached"}}');

    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) return reply(res, 413, '{"error":"too large"}');
      chunks.push(c);
    }
    calls++;
    const t0 = Date.now();
    const upstream = await fetch(route.host + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...route.auth() },
      body: Buffer.concat(chunks),
      signal: AbortSignal.timeout(240_000),
    });
    const text = await upstream.text();
    const u = usageOf(text);
    if (u) for (const k of Object.keys(totals)) totals[k] += u[k];
    console.log(
      `call ${calls}/${maxCalls} ${name} ${upstream.status} ${Date.now() - t0} ms` +
        (u ? ` in ${u.in} (cached ${u.cached}) out ${u.out}; total in ${totals.in} out ${totals.out}` : ""),
    );
    reply(res, upstream.status, text);
  } catch (e) {
    console.log(`proxy error: ${e?.name ?? "error"}`);
    if (!res.headersSent) reply(res, 502, '{"error":{"message":"proxy upstream error"}}');
  }
});

server.listen(port, "127.0.0.1", () => console.log(`AI proxy on http://127.0.0.1:${port}, max ${maxCalls} calls. Run: adb reverse tcp:${port} tcp:${port}`));
