// Shared esbuild setup for the plugin build (esbuild.config.mjs) and the preview harness
// (scripts/preview.mjs). Both builds compile the same Svelte UI the same way, so a preview
// screenshot shows exactly what the plugin draws inside the canvas.
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sveltePlugin from "esbuild-svelte";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const common = {
  bundle: true,
  platform: "browser",
  target: "es2022",
  mainFields: ["svelte", "browser", "module", "main"],
  conditions: ["svelte", "browser"],
  loader: { ".woff2": "dataurl", ".png": "dataurl" },
  absWorkingDir: ROOT,
  write: false,
  logLevel: "warning",
};

/**
 * Every Svelte-scoped selector gets one extra ID-level of specificity (`:not(#\#)` matches every
 * element but counts as an ID). Obsidian's app.css, themes and snippets only use class/element
 * selectors (e.g. `.is-tablet button:not(.clickable-icon)` = 0,3,1), so component styles always win,
 * while the low-specificity reset in tokens.css still loses against component styles.
 */
export function bumpSvelteSpecificity(css) {
  return css.replace(/\.svelte-[a-z0-9]+(?![\w-])/g, (m) => `${m}:not(#\\#)`);
}

function svelte(dev) {
  return sveltePlugin({ compilerOptions: { css: "external", dev } });
}

/** Writes esbuild's in-memory output: renames files, post-processes CSS, copies static files. */
function outputWriter({ outdirs, rename = {}, copy = [], onWritten }) {
  return {
    name: "su-output",
    setup(build) {
      build.onEnd(async (result) => {
        if (result.errors.length > 0 || !result.outputFiles) return;
        for (const outdir of outdirs) {
          await mkdir(outdir, { recursive: true });
          for (const file of result.outputFiles) {
            const base = path.basename(file.path);
            const name = rename[base] ?? base;
            const contents = name.endsWith(".css") ? bumpSvelteSpecificity(file.text) : file.contents;
            await writeFile(path.join(outdir, name), contents);
          }
          for (const src of copy) await copyFile(path.join(ROOT, src), path.join(outdir, path.basename(src)));
        }
        onWritten?.();
      });
    },
  };
}

/** Options for the Obsidian plugin bundle: dist/main.js + dist/styles.css + dist/manifest.json. */
export function pluginBuildOptions({ prod, extraOutdirs = [] }) {
  return {
    ...common,
    entryPoints: ["src/main.ts"],
    outfile: "dist/main.js",
    format: "cjs",
    external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
    sourcemap: prod ? false : "inline",
    minify: prod,
    treeShaking: true,
    logLevel: "info",
    plugins: [
      svelte(!prod),
      outputWriter({
        outdirs: [path.join(ROOT, "dist"), ...extraOutdirs],
        rename: { "main.css": "styles.css" },
        copy: ["manifest.json"],
        onWritten: () => console.log(`[studied-u] wrote dist/ (${prod ? "production" : "dev"})`),
      }),
    ],
  };
}

/** Options for the preview bundle (same App, FakeServices, no Obsidian). */
export function previewBuildOptions({ outdir, define }) {
  return {
    ...common,
    entryPoints: { entry: "preview/entry.ts" },
    outdir,
    format: "iife",
    sourcemap: false,
    minify: false,
    define,
    plugins: [svelte(false), outputWriter({ outdirs: [outdir] })],
  };
}
