#!/usr/bin/env node
// Build and install the plugin into both dev vaults, reload it in the emulator's Obsidian, open the view.
//
//   node scripts/deploy.mjs [--route <route>] [--params k=v ...] [--shot <out.png>] [--no-build] [--no-emulator] [--replay]
//   --replay also pushes the AI recordings (tests/fixtures/ai) to Studied.u-Spike/replay/ in the emulator vault, for the
//   devMode command "Studied.u dev: load recorded proposals" (src/obsidian/dev-proposals.ts).
//   npm run deploy -- --route calendar --params event=exam-informatik-systeme --shot .preview-cache/shots/cal.png
//
// Steps: build -> copy dist/* to ~/dev/studied-u-dev-vault/.obsidian/plugins/studied-u/ -> make sure
// "studied-u" is in community-plugins.json (PC copy) -> adb push the same files (and an updated
// community-plugins.json) into the emulator's dev vault ($SU_DEVICE_VAULT, default /sdcard/Documents/StudiedU-Dev) -> start Obsidian if needed -> reload the
// plugin via CDP (disable + enable, or loadManifests + enablePluginAndSave the first time) -> open the
// view (+ route) -> optional screenshot of the whole emulator screen (adb exec-out screencap -p).
// The real vault is never touched.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { adb, attachConsolePrinter, CdpError, connect, obsidianPid, OBSIDIAN_PACKAGE, selectDevice } from "./cdp.mjs";
import { ROOT } from "./build-lib.mjs";

const PLUGIN_ID = "studied-u";
const FILES = ["main.js", "manifest.json", "styles.css"];
const PC_VAULT = path.join(os.homedir(), "dev/studied-u-dev-vault");
const DEVICE_VAULT = process.env.SU_DEVICE_VAULT || "/sdcard/Documents/StudiedU-Dev";

class DeployError extends Error {}
const fail = (msg) => {
  throw new DeployError(msg);
};
const step = (msg) => console.log(`deploy: ${msg}`);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const opts = { route: null, params: {}, shot: null, build: true, emulator: true, replay: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--route") opts.route = argv[++i];
    else if (a === "--params") {
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--") && argv[i + 1].includes("=")) {
        const [k, ...v] = argv[++i].split("=");
        opts.params[k] = v.join("=");
      }
    } else if (a === "--shot") opts.shot = path.resolve(argv[++i] ?? fail("--shot needs a file"));
    else if (a === "--no-build") opts.build = false;
    else if (a === "--no-emulator") opts.emulator = false;
    else if (a === "--replay") opts.replay = true;
    else if (a === "-h" || a === "--help") {
      console.log("usage: node scripts/deploy.mjs [--route r] [--params k=v ...] [--shot out.png] [--no-build] [--no-emulator] [--replay]");
      process.exit(0);
    } else fail(`unknown argument ${a}`);
  }
  if (Object.keys(opts.params).length && !opts.route) fail("--params needs --route");
  return opts;
}

function withPlugin(list) {
  const ids = Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  return ids.includes(PLUGIN_ID) ? { ids, changed: false } : { ids: [...ids, PLUGIN_ID], changed: true };
}

function build() {
  step("building (production)");
  const r = spawnSync(process.execPath, ["esbuild.config.mjs", "production"], { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) fail("build failed");
}

/** The default is off for real installs; the dev vaults need the dev commands, spikes, proxy and pretend-today. */
function withDevMode(raw) {
  let data = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    fail("cannot parse the plugin's data.json");
  }
  return data.devMode === true ? null : `${JSON.stringify({ ...data, devMode: true }, null, 2)}\n`;
}

function installOnPc() {
  const dir = path.join(PC_VAULT, ".obsidian/plugins", PLUGIN_ID);
  if (!existsSync(path.join(PC_VAULT, ".obsidian"))) fail(`dev vault not found: ${PC_VAULT}`);
  mkdirSync(dir, { recursive: true });
  for (const f of FILES) copyFileSync(path.join(ROOT, "dist", f), path.join(dir, f));
  const dataFile = path.join(dir, "data.json");
  const data = withDevMode(existsSync(dataFile) ? readFileSync(dataFile, "utf8") : "");
  if (data) writeFileSync(dataFile, data);
  const cpFile = path.join(PC_VAULT, ".obsidian/community-plugins.json");
  const current = existsSync(cpFile) ? JSON.parse(readFileSync(cpFile, "utf8")) : [];
  const { ids, changed } = withPlugin(current);
  if (changed) writeFileSync(cpFile, `${JSON.stringify(ids, null, 2)}\n`);
  step(`PC dev vault: copied ${FILES.join(", ")}${changed ? ", enabled in community-plugins.json" : ""}`);
}

async function waitForBoot() {
  selectDevice();
  for (let i = 0; i < 240; i++) {
    if (String(adb(["shell", "getprop", "sys.boot_completed"])).trim() === "1") return;
    if (i === 0) step("waiting for the emulator to finish booting");
    await delay(500);
  }
  fail("emulator did not finish booting within 2 minutes");
}

function installOnDevice() {
  const pluginDir = `${DEVICE_VAULT}/.obsidian/plugins/${PLUGIN_ID}`;
  adb(["shell", "mkdir", "-p", pluginDir]);
  for (const f of FILES) adb(["push", path.join(ROOT, "dist", f), `${pluginDir}/${f}`]);

  const dataPath = `${pluginDir}/data.json`;
  const data = withDevMode(String(adb(["shell", `cat '${dataPath}' 2>/dev/null || true`])).trim());
  if (data) {
    mkdirSync(path.join(ROOT, ".preview-cache"), { recursive: true });
    const tmp = mkdtempSync(path.join(ROOT, ".preview-cache", "deploy-"));
    const local = path.join(tmp, "data.json");
    writeFileSync(local, data);
    adb(["push", local, dataPath]);
    rmSync(tmp, { recursive: true, force: true });
  }

  const cpPath = `${DEVICE_VAULT}/.obsidian/community-plugins.json`;
  const raw = String(adb(["shell", `cat '${cpPath}' 2>/dev/null || true`])).trim();
  let current = [];
  try {
    current = raw ? JSON.parse(raw) : [];
  } catch {
    fail(`cannot parse ${cpPath} on the device`);
  }
  const { ids, changed } = withPlugin(current);
  if (changed) {
    mkdirSync(path.join(ROOT, ".preview-cache"), { recursive: true });
    const tmp = mkdtempSync(path.join(ROOT, ".preview-cache", "deploy-"));
    const local = path.join(tmp, "community-plugins.json");
    writeFileSync(local, `${JSON.stringify(ids, null, 2)}\n`);
    adb(["push", local, cpPath]);
    rmSync(tmp, { recursive: true, force: true });
  }
  step(`emulator vault: pushed ${FILES.join(", ")}${changed ? ", enabled in community-plugins.json" : ""}`);
}

/** Recordings + extract inputs (no keys in them: replay never stores headers). */
function pushReplay() {
  const dir = `${DEVICE_VAULT}/Studied.u-Spike/replay`;
  adb(["shell", "mkdir", "-p", `${dir}/extract-inputs`]);
  adb(["push", path.join(ROOT, "tests/fixtures/ai") + "/.", `${dir}/`]);
  step(`emulator vault: pushed AI recordings to Studied.u-Spike/replay`);
}

async function ensureObsidianInFront() {
  const before = obsidianPid();
  adb(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  // Starts Obsidian, or brings the running instance to the front.
  adb(["shell", "monkey", "-p", OBSIDIAN_PACKAGE, "-c", "android.intent.category.LAUNCHER", "1"]);
  step(before ? `Obsidian running (pid ${before})` : "starting Obsidian");
  const client = await connect({ waitMs: 90000 });
  for (let i = 0; i < 180; i++) {
    try {
      if (await client.evaluate("!!(window.app && app.workspace && app.workspace.layoutReady && app.plugins)")) return client;
    } catch {
      // page still loading
    }
    await delay(500);
  }
  client.close();
  fail("Obsidian started but its workspace never became ready (90 s)");
}

async function reloadPlugin(client, opts) {
  const errors = [];
  attachConsolePrinter(client, (line) => {
    if (/^\[(exception|console\.error|log\.error)\]/.test(line)) errors.push(line);
  });
  await client.send("Runtime.enable");
  await client.send("Log.enable");
  errors.length = 0; // ignore messages replayed from before this deploy

  const result = await client.evaluate(`(async () => {
    const id = ${JSON.stringify(PLUGIN_ID)};
    const P = app.plugins;
    const wasLoaded = !!P.plugins[id];
    if (wasLoaded) await P.disablePlugin(id);
    await P.loadManifests();
    if (!P.manifests[id]) return { ok: false, error: "manifest not found in .obsidian/plugins/" + id };
    if (wasLoaded) await P.enablePlugin(id);
    else await P.enablePluginAndSave(id);
    const plugin = P.plugins[id];
    if (!plugin) return { ok: false, error: "plugin did not load (see errors below)" };
    const route = ${JSON.stringify(opts.route)};
    if (route) await plugin.navigate(route, ${JSON.stringify(opts.params)});
    else await plugin.activateView();
    await document.fonts.ready;
    // two frames, so the new view is painted before a screenshot
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const q = (s) => document.querySelector(s);
    const display = (el) => (el ? getComputedStyle(el).display : "absent");
    const canvas = q(".workspace-leaf-content[data-type='studied-u-view'] [data-su-canvas]");
    const header = q(".workspace-leaf-content[data-type='studied-u-view'] > .view-header");
    const tabs = q(".workspace-split.mod-root .workspace-tab-header-container");
    const box = canvas ? canvas.getBoundingClientRect() : null;
    return {
      ok: !!canvas,
      error: canvas ? undefined : "view opened but no canvas found",
      reloaded: wasLoaded,
      version: P.manifests[id].version,
      route: q(".su-root") ? q(".su-root").dataset.route : null,
      scale: canvas ? Number(canvas.dataset.scale) : null,
      canvasBox: box ? [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)] : null,
      viewport: [innerWidth, innerHeight],
      suActive: document.body.classList.contains("su-active"),
      tabHeader: display(tabs),
      viewHeader: display(header),
    };
  })()`);
  await delay(300); // let late console errors arrive
  return { result, errors };
}

async function screenshot(file) {
  mkdirSync(path.dirname(file), { recursive: true });
  const png = adb(["exec-out", "screencap", "-p"], { binary: true });
  if (png.length < 100 || png.readUInt32BE(0) !== 0x89504e47) fail("screencap did not return a PNG");
  writeFileSync(file, png);
  step(`screenshot ${file} (${png.readUInt32BE(16)}x${png.readUInt32BE(20)})`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.build) build();
  for (const f of FILES) if (!existsSync(path.join(ROOT, "dist", f))) fail(`dist/${f} missing (run npm run build)`);
  installOnPc();
  if (!opts.emulator) return;

  await waitForBoot();
  installOnDevice();
  if (opts.replay) pushReplay();
  const client = await ensureObsidianInFront();
  try {
    const { result, errors } = await reloadPlugin(client, opts);
    for (const e of errors) console.log(`deploy: page ${e}`);
    if (!result?.ok) fail(`plugin reload failed: ${result?.error ?? "no result"}`);
    step(
      `${result.reloaded ? "reloaded" : "enabled"} ${PLUGIN_ID} ${result.version}, route=${result.route}, ` +
        `scale=${result.scale}, canvas=${result.canvasBox?.join(",")}, viewport=${result.viewport.join("x")}, ` +
        `su-active=${result.suActive}, tab header ${result.tabHeader}, view header ${result.viewHeader}`,
    );
  } finally {
    client.close();
  }
  if (opts.shot) await screenshot(opts.shot);
}

try {
  await main();
} catch (err) {
  const known = err instanceof DeployError || err instanceof CdpError;
  console.error(`deploy: ERROR: ${known ? err.message : (err?.stack ?? err)}`);
  process.exitCode = 1;
}
