// Runs a TypeScript entry of the plugin's own code on the PC (pack-check, pack-context): bundles it with esbuild
// into a temp folder, imports it and calls its `run(input)`, which returns `{ ok, text }`.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** `entry` relative to the repo root, e.g. "scripts/pack-check-entry.ts". */
export async function runEntry(entry, input) {
  const tmp = mkdtempSync(join(tmpdir(), "su-entry-"));
  try {
    const file = join(tmp, "entry.mjs");
    await build({ entryPoints: [join(ROOT, entry)], bundle: true, platform: "node", format: "esm", outfile: file, logLevel: "error" });
    const { run } = await import(pathToFileURL(file).href);
    return await run(input);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Splits `--name value` options and `--flag`s off argv: `takeOptions(args, ["data"], ["json"])` → { data, json }. Changes args. */
export function takeOptions(args, names, flags = []) {
  const out = {};
  for (const name of names) {
    const at = args.indexOf(`--${name}`);
    if (at >= 0) out[name] = args.splice(at, 2)[1];
  }
  for (const flag of flags) {
    const at = args.indexOf(`--${flag}`);
    if (at >= 0) {
      args.splice(at, 1);
      out[flag] = true;
    }
  }
  return out;
}
