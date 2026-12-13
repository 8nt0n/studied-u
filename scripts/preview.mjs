#!/usr/bin/env node
// Preview harness: renders one route of the real App (with FakeServices) in headless Chrome and saves
// a PNG, without Obsidian. Safe to run many times in parallel (each run builds into its own temp dir
// under .preview-cache/ and uses its own Chrome profile).
//
//   node scripts/preview.mjs <route> <out.png> [--state key=value ...] [--size 1920x1080] [--frame] [--keep]
//
//   route     home | session | calendar | stats | trophies | settings
//   --state   params for the route, e.g. --state sidebar=open, --state toast=1, --state event=exam-informatik-systeme
//             (several: --state a=1 b=2  or  --state a=1 --state b=2)
//   --size    window size in CSS px (default 1920x1080 = canvas scale 1, pixel-comparable to the mockups)
//   --frame   grey letterbox + magenta outline around the 1920x1080 stage (to check scaling)
//   --keep    keep the temp build dir for debugging (open its index.html#route in a browser)
//   --budget  virtual time budget in ms for fonts/images (default 3000)
//
// Env: SU_VAULT = vault used for icons/resources (default: the dev vault ~/dev/studied-u-dev-vault; only read from).
//      SU_CHROME = Chrome binary (default google-chrome).
import { spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import esbuild from "esbuild";
import { previewBuildOptions, ROOT } from "./build-lib.mjs";

const DEFAULT_VAULT = path.join(os.homedir(), "dev/studied-u-dev-vault");
const CHROME = process.env.SU_CHROME || "google-chrome";
const USAGE =
  "usage: node scripts/preview.mjs <route> <out.png> [--state key=value ...] [--size 1920x1080] [--frame] [--keep]";

class PreviewError extends Error {}

function fail(message) {
  throw new PreviewError(message);
}

async function knownRoutes() {
  const src = await readFile(path.join(ROOT, "src/ui/routes.ts"), "utf8");
  const match = src.match(/export const ROUTES = \[([^\]]*)\]/);
  if (!match) fail("could not read ROUTES from src/ui/routes.ts");
  return [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

function addState(state, pair) {
  const eq = pair.indexOf("=");
  if (eq <= 0) fail(`--state expects key=value, got "${pair}"`);
  state[pair.slice(0, eq)] = pair.slice(eq + 1);
}

function parseArgs(argv) {
  const positional = [];
  const state = {};
  let size = "1920x1080";
  let keep = false;
  let frame = false;
  let budget = 3000;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--state") {
      let consumed = 0;
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--") && argv[i + 1].includes("=")) {
        addState(state, argv[++i]);
        consumed++;
      }
      if (!consumed) fail("--state needs key=value");
    } else if (arg.startsWith("--state=")) addState(state, arg.slice("--state=".length));
    else if (arg === "--size") size = argv[++i];
    else if (arg.startsWith("--size=")) size = arg.slice("--size=".length);
    else if (arg === "--budget") budget = Number(argv[++i]);
    else if (arg === "--keep") keep = true;
    else if (arg === "--frame") frame = true;
    else if (arg === "-h" || arg === "--help") {
      console.log(USAGE);
      process.exit(0);
    } else if (arg.startsWith("--")) fail(`unknown option ${arg}\n${USAGE}`);
    else positional.push(arg);
  }
  if (positional.length !== 2) fail(USAGE);
  const m = /^(\d+)x(\d+)$/.exec(size ?? "");
  if (!m) fail(`--size must look like 1920x1080, got "${size}"`);
  if (!Number.isFinite(budget) || budget < 0) fail("--budget must be a number of ms");
  return {
    route: positional[0],
    out: path.resolve(positional[1]),
    state,
    width: Number(m[1]),
    height: Number(m[2]),
    keep,
    frame,
    budget,
  };
}

function routeHash(opts) {
  const query = new URLSearchParams(opts.state).toString();
  return `#${opts.route}${query ? `?${query}` : ""}`;
}

function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(12) !== 0x49484452) return null; // "IHDR"
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function runChrome(args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(CHROME, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stderr: `${stderr}\n${err.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stderr });
    });
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const routes = await knownRoutes();
  if (!routes.includes(opts.route)) fail(`unknown route "${opts.route}" (known: ${routes.join(", ")})`);

  const vault = path.resolve(process.env.SU_VAULT || DEFAULT_VAULT);
  const cacheDir = path.join(ROOT, ".preview-cache");
  await mkdir(cacheDir, { recursive: true });
  const runDir = await mkdtemp(path.join(cacheDir, "run-"));

  try {
    try {
      await esbuild.build(
        previewBuildOptions({
          outdir: runDir,
          define: { __SU_VAULT_URL__: JSON.stringify(pathToFileURL(vault).href) },
        }),
      );
    } catch (err) {
      fail(`build failed: ${err.message}`);
    }
    await copyFile(path.join(ROOT, "preview/index.html"), path.join(runDir, "index.html"));

    const hash = routeHash(opts);
    const url = `${pathToFileURL(path.join(runDir, "index.html")).href}${opts.frame ? "?frame=1" : ""}${hash}`;
    await mkdir(path.dirname(opts.out), { recursive: true });
    await rm(opts.out, { force: true });

    const { code, stderr } = await runChrome(
      [
        "--headless=new",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        `--window-size=${opts.width},${opts.height}`,
        `--screenshot=${opts.out}`,
        `--virtual-time-budget=${opts.budget}`,
        `--user-data-dir=${path.join(runDir, "chrome-profile")}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-sync",
        "--mute-audio",
        "--allow-file-access-from-files",
        "--enable-logging=stderr",
        "--log-level=0",
        url,
      ],
      60000,
    );

    // Surface console output and page errors (a blank screenshot is usually a runtime error).
    for (const line of stderr.split("\n")) {
      if (/:CONSOLE[(:]|Uncaught/.test(line)) console.log(`page: ${line.replace(/^\[[^\]]*\]\s*/, "")}`);
    }

    let png;
    try {
      png = await readFile(opts.out);
    } catch {
      console.error(stderr.split("\n").slice(-15).join("\n"));
      fail(`chrome (exit ${code}) did not write ${opts.out}`);
    }
    const size = pngSize(png);
    if (!size) fail(`${opts.out} is not a PNG`);
    console.log(`saved ${opts.out} (${size.width}x${size.height}) ${hash}`);
    if (size.width !== opts.width || size.height !== opts.height) {
      console.warn(`preview: warning: screenshot is ${size.width}x${size.height}, expected ${opts.width}x${opts.height}`);
      return 2;
    }
    return 0;
  } finally {
    if (opts.keep) console.log(`kept build: ${runDir}/index.html${routeHash(opts)}`);
    else await rm(runDir, { recursive: true, force: true });
  }
}

try {
  process.exitCode = await main();
} catch (err) {
  console.error(`preview: ${err instanceof PreviewError ? err.message : (err?.stack ?? err)}`);
  process.exitCode = 1;
}
