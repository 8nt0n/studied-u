// Obsidian glue for anchors: write an ID into a note with `vault.process` and read IDs back from `metadataCache`.

import type { App, CachedMetadata, TFile } from "obsidian";
import { generateAnchorId, isAnchorId } from "../../core/anchors/anchor-id";
import { type AnchorTarget, insertAnchor } from "../../core/anchors/placement";

/** Every Studied.u anchor Obsidian has indexed for a note, with the 0-based line range of its block. */
export function anchorsInCache(cache: CachedMetadata | null): Map<string, { startLine: number; endLine: number }> {
  const out = new Map<string, { startLine: number; endLine: number }>();
  for (const [id, block] of Object.entries(cache?.blocks ?? {})) {
    if (isAnchorId(id)) out.set(id, { startLine: block.position.start.line, endLine: block.position.end.line });
  }
  return out;
}

/** Resolves once Obsidian has re-indexed `file` (metadataCache "changed"), or after `timeoutMs`. */
export function waitForCacheUpdate(app: App, file: TFile, timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    const ref = app.metadataCache.on("changed", (changed) => {
      if (changed.path !== file.path) return;
      window.clearTimeout(timer);
      app.metadataCache.offref(ref);
      resolve(true);
    });
    const timer = window.setTimeout(() => {
      app.metadataCache.offref(ref);
      resolve(false);
    }, timeoutMs);
  });
}

/**
 * Writes a new anchor for `target` into `file` atomically and waits until Obsidian has indexed it.
 * `taken` = IDs to avoid besides the note's own (vault-wide index later). Returns the new ID.
 */
export async function addAnchor(app: App, file: TFile, target: AnchorTarget, taken: ReadonlySet<string> = new Set()): Promise<string> {
  const used = new Set([...taken, ...anchorsInCache(app.metadataCache.getFileCache(file)).keys()]);
  const id = generateAnchorId(Math.random, used);
  const indexed = waitForCacheUpdate(app, file);
  await app.vault.process(file, (text) => insertAnchor(text, target, id));
  await indexed;
  return id;
}
