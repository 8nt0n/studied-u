#!/usr/bin/env node
// Chrome DevTools Protocol client for Obsidian's WebView in the Android emulator.
// Finds the current Obsidian pid and its webview_devtools_remote socket and sets up the adb forward
// itself, so it keeps working after Obsidian restarts (the pid, and with it the socket, changes).
//
//   node scripts/cdp.mjs eval "<js expression>"   evaluate in the page (promises awaited), print JSON
//   node scripts/cdp.mjs shot <out.png>           screenshot of the WebView content (CDP)
//   node scripts/cdp.mjs console [seconds]        stream console messages + exceptions (default 10 s)
//
// In the page, `app` is Obsidian's App, e.g.
//   node scripts/cdp.mjs eval "app.plugins.plugins['studied-u'].navigate('calendar')"
// Env: ADB (adb binary), ANDROID_SERIAL (device), CDP_PORT (local port, default 9222), CDP_TIMEOUT_MS.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const ADB = process.env.ADB || path.join(os.homedir(), "Android/Sdk/platform-tools/adb");
export const OBSIDIAN_PACKAGE = "md.obsidian";
export const AVD_NAME = "StudiedU_Tablet";
const PORT = Number(process.env.CDP_PORT) || 9222;

export class CdpError extends Error {}

let serial = process.env.ANDROID_SERIAL || null;

function runAdb(args, { input, binary = false, allowFail = false } = {}) {
  const fullArgs = serial ? ["-s", serial, ...args] : args;
  const r = spawnSync(ADB, fullArgs, { input, encoding: binary ? "buffer" : "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new CdpError(`cannot run adb (${ADB}): ${r.error.message}`);
  if (r.status !== 0 && !allowFail) {
    const err = binary ? r.stderr.toString() : r.stderr;
    throw new CdpError(`adb ${args.join(" ")} failed: ${(err || "").trim() || `exit ${r.status}`}`);
  }
  return r;
}

/** Chooses the device: ANDROID_SERIAL, the only connected device, or the StudiedU_Tablet emulator. */
export function selectDevice() {
  if (serial) return serial;
  const out = runAdb(["devices"]).stdout;
  const devices = out
    .split("\n")
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter(([id, state]) => id && state === "device")
    .map(([id]) => id);
  if (devices.length === 0) {
    throw new CdpError(
      `no Android device connected. Start the emulator: ~/Android/Sdk/emulator/emulator -avd ${AVD_NAME}`,
    );
  }
  if (devices.length === 1) return (serial = devices[0]);
  for (const id of devices) {
    const name = spawnSync(ADB, ["-s", id, "emu", "avd", "name"], { encoding: "utf8" }).stdout?.split("\n")[0]?.trim();
    if (name === AVD_NAME) return (serial = id);
  }
  throw new CdpError(`several devices connected (${devices.join(", ")}); set ANDROID_SERIAL`);
}

/** adb with the selected device. Returns stdout (string, or Buffer with binary: true). */
export function adb(args, options = {}) {
  selectDevice();
  return runAdb(args, options).stdout;
}

export function obsidianPid() {
  selectDevice();
  const r = runAdb(["shell", "pidof", OBSIDIAN_PACKAGE], { allowFail: true });
  const pid = Number(String(r.stdout).trim().split(/\s+/)[0]);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

/** The WebView devtools socket of this pid ("webview_devtools_remote_<pid>"), or null. */
export function devtoolsSocket(pid) {
  const unix = adb(["shell", "cat", "/proc/net/unix"]);
  const name = `webview_devtools_remote_${pid}`;
  return unix.includes(`@${name}`) ? name : null;
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Connects to Obsidian's page. Waits up to waitMs for Obsidian to be running and debuggable.
 * Returns { send, evaluate, on, close, pid }.
 */
export async function connect({ waitMs = 0, timeoutMs = Number(process.env.CDP_TIMEOUT_MS) || 30000 } = {}) {
  selectDevice();
  const deadline = Date.now() + waitMs;
  let pid = null;
  let socket = null;
  let pages = null;
  for (;;) {
    pid = obsidianPid();
    socket = pid ? devtoolsSocket(pid) : null;
    if (socket) {
      adb(["forward", `tcp:${PORT}`, `localabstract:${socket}`]);
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/json`, { signal: AbortSignal.timeout(3000) });
        pages = (await res.json()).filter((p) => p.type === "page" && p.webSocketDebuggerUrl);
      } catch {
        pages = null;
      }
      if (pages?.length) break;
    }
    if (Date.now() >= deadline) {
      if (!pid) throw new CdpError(`Obsidian is not running (start: adb shell monkey -p ${OBSIDIAN_PACKAGE} -c android.intent.category.LAUNCHER 1)`);
      if (!socket) throw new CdpError(`Obsidian (pid ${pid}) has no webview_devtools_remote socket yet`);
      throw new CdpError(`no debuggable page on webview_devtools_remote_${pid}`);
    }
    await delay(500);
  }
  const page = pages.find((p) => /^https?:\/\/localhost/.test(p.url)) ?? pages[0];

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let nextId = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method) {
      for (const fn of listeners.get(msg.method) ?? []) fn(msg.params);
    }
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new CdpError(`cannot open the DevTools websocket (${page.webSocketDebuggerUrl})`));
  });
  ws.onclose = () => {
    for (const resolve of pending.values()) resolve({ error: { message: "connection closed (page reloaded?)" } });
    pending.clear();
  };

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new CdpError(`${method} timed out after ${timeoutMs} ms (page reloaded or busy?)`));
      }, timeoutMs);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(new CdpError(`${method}: ${msg.error.message}`));
        else resolve(msg.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });

  /** Evaluates an expression (promises awaited) and returns its JSON value; page exceptions throw. */
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new CdpError(`page error: ${d.exception?.description ?? d.exception?.value ?? d.text}`);
    }
    return r.result?.value;
  };

  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  };

  return { pid, send, evaluate, on, close: () => ws.close() };
}

/** Formats Runtime.consoleAPICalled / Runtime.exceptionThrown / Log.entryAdded events as text lines. */
export function attachConsolePrinter(client, print = (line) => console.log(line)) {
  client.on("Runtime.consoleAPICalled", (p) => {
    const text = p.args.map((a) => a.value ?? a.description ?? a.unserializableValue ?? a.type).join(" ");
    print(`[console.${p.type}] ${text}`);
  });
  client.on("Runtime.exceptionThrown", (p) => {
    const d = p.exceptionDetails;
    print(`[exception] ${d.exception?.description ?? d.text}`);
  });
  client.on("Log.entryAdded", (p) => {
    if (p.entry.level === "error" || p.entry.level === "warning") print(`[log.${p.entry.level}] ${p.entry.text} ${p.entry.url ?? ""}`);
  });
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (!["eval", "shot", "console"].includes(cmd)) {
    console.log('usage: node scripts/cdp.mjs eval "<js>" | shot <out.png> | console [seconds]');
    process.exitCode = cmd ? 1 : 0;
    return;
  }
  const client = await connect({ waitMs: 5000 });
  try {
    if (cmd === "eval") {
      if (!arg) throw new CdpError("eval needs an expression");
      console.log(JSON.stringify((await client.evaluate(arg)) ?? null, null, 1));
    } else if (cmd === "shot") {
      if (!arg) throw new CdpError("shot needs an output file");
      const r = await client.send("Page.captureScreenshot", { format: "png" });
      writeFileSync(arg, Buffer.from(r.data, "base64"));
      console.log(`saved ${path.resolve(arg)}`);
    } else {
      attachConsolePrinter(client);
      await client.send("Runtime.enable");
      await client.send("Log.enable");
      await delay((Number(arg) || 10) * 1000);
    }
  } finally {
    client.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await main();
  } catch (err) {
    console.error(`cdp: ${err instanceof CdpError ? err.message : (err?.stack ?? err)}`);
    process.exitCode = 1;
  }
}
