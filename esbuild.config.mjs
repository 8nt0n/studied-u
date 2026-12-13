// Plugin build. `npm run build` = production bundle; `npm run dev` = watch mode that also copies
// every build into the dev vault (~/dev/studied-u-dev-vault) so a plugin reload picks it up.
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import esbuild from "esbuild";
import { pluginBuildOptions } from "./scripts/build-lib.mjs";

const prod = process.argv[2] === "production";
const devVaultPlugin = path.join(os.homedir(), "dev/studied-u-dev-vault/.obsidian/plugins/studied-u");
const extraOutdirs = !prod && existsSync(path.dirname(devVaultPlugin)) ? [devVaultPlugin] : [];

const ctx = await esbuild.context(pluginBuildOptions({ prod, extraOutdirs }));
if (prod) {
  try {
    await ctx.rebuild();
  } catch {
    process.exitCode = 1;
  } finally {
    await ctx.dispose();
  }
} else {
  if (extraOutdirs.length) console.log(`[studied-u] watch mode, also copying to ${devVaultPlugin}`);
  await ctx.watch();
}
