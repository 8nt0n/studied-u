// Spike 2: write anchors with vault.process, read them back from metadataCache, check the editor hides them.
import { type App, MarkdownView, TFile, type WorkspaceLeaf } from "obsidian";
import { findAnchorInLine } from "../core/anchors/anchor-id";
import { type AnchorTarget, kindForSection } from "../core/anchors/placement";
import { addAnchor, anchorsInCache, waitForCacheUpdate } from "../obsidian/anchors/vault-anchors";

export const SPIKE_FOLDER = "Studied.u-Spike";
const NOTE = `${SPIKE_FOLDER}/Anchor test.md`;

const CONTENT = `# Anchor test

Das Spiralmodell durchläuft vier Quadranten: Ziele festlegen, Risiken analysieren,
entwickeln und testen, nächsten Zyklus planen.

- Wasserfallmodell: lineare Phasen
- Spiralmodell: iterativ, risikogetrieben
  - Boehm 1986

| Modell | Iterativ |
|---|---|
| Wasserfall | nein |
| Spiral | ja |

> [!note] Merke
> Jeder Zyklus endet mit einem Review.

> Ein Zitat über Risiken.

Letzter Absatz ohne Anker.
`;

const nextFrame = () => new Promise((r) => window.requestAnimationFrame(() => window.setTimeout(r, 50)));

async function ensureNote(app: App): Promise<TFile> {
  if (!app.vault.getAbstractFileByPath(SPIKE_FOLDER)) await app.vault.createFolder(SPIKE_FOLDER);
  const existing = app.vault.getAbstractFileByPath(NOTE);
  if (existing instanceof TFile) {
    const done = waitForCacheUpdate(app, existing);
    await app.vault.modify(existing, CONTENT);
    await done;
    return existing;
  }
  const file = await app.vault.create(NOTE, CONTENT);
  await waitForCacheUpdate(app, file);
  return file;
}

/** Fresh target for a block kind from the current cache (lines shift after every write). */
function target(app: App, file: TFile, kind: AnchorTarget["kind"]): AnchorTarget {
  const cache = app.metadataCache.getFileCache(file);
  if (kind === "listItem") {
    const item = cache?.listItems?.[1]; // "Spiralmodell: ..." (has a child item)
    if (!item) throw new Error("no list item");
    return { kind, startLine: item.position.start.line, endLine: item.position.end.line };
  }
  const section = cache?.sections?.find((s) => kindForSection(s.type) === kind);
  if (!section) throw new Error(`no ${kind} section`);
  return { kind, startLine: section.position.start.line, endLine: section.position.end.line };
}

function editorLines(leaf: WorkspaceLeaf): string[] {
  return Array.from(leaf.view.containerEl.querySelectorAll(".cm-content .cm-line")).map((el) => el.textContent ?? "");
}

export async function runAnchorSpike(app: App) {
  const file = await ensureNote(app);
  const ids: Record<string, string> = {};
  for (const kind of ["paragraph", "listItem", "table", "callout", "blockquote"] as const) {
    ids[kind] = await addAnchor(app, file, target(app, file, kind));
  }
  const text = await app.vault.read(file);
  const cache = app.metadataCache.getFileCache(file);
  const blocks = Object.fromEntries(anchorsInCache(cache));
  const sectionIds = (cache?.sections ?? []).map((s) => `${s.type}:${s.position.start.line}-${s.position.end.line}${s.id ? `#${s.id}` : ""}`);
  const listItemIds = (cache?.listItems ?? []).map((l) => `${l.position.start.line}${l.id ? `#${l.id}` : ""}`);
  const indexed = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, id in blocks]));

  // Editor: Live Preview, then source mode, then reading view.
  const leaf = app.workspace.getLeaf("tab");
  const editor: Record<string, unknown> = {};
  try {
    for (const [mode, source] of [["livePreview", false], ["source", true]] as const) {
      await leaf.openFile(file, { state: { mode: "source", source }, active: true });
      await nextFrame();
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) throw new Error("not a MarkdownView");
      const paragraphLine = text.split("\n").findIndex((l) => l.includes(`^${ids.paragraph}`));
      view.editor.setCursor({ line: 0, ch: 0 });
      await nextFrame();
      const away = editorLines(leaf);
      view.editor.setCursor({ line: paragraphLine, ch: 0 });
      await nextFrame();
      const onLine = editorLines(leaf);
      editor[mode] = {
        visibleMarkersCursorAway: away.filter((l) => l.includes("^su-")),
        paragraphLineCursorAway: away.find((l) => l.startsWith("entwickeln")),
        paragraphLineCursorOn: onLine.find((l) => l.startsWith("entwickeln")),
        ownLineMarkerLinesAway: away.filter((l) => l.trim() === "").length,
        markerLinesInDoc: text.split("\n").filter((l) => findAnchorInLine(l)).length,
      };
    }
    await leaf.setViewState({ type: "markdown", state: { file: file.path, mode: "preview" }, active: true });
    await nextFrame();
    await nextFrame();
    const preview = leaf.view.containerEl.querySelector(".markdown-preview-view");
    const previewText = preview?.textContent ?? "";
    editor.reading = {
      containsCaretSu: previewText.includes("^su-"),
      containsAnyId: Object.values(ids).some((id) => previewText.includes(id)),
      sample: previewText.replace(/\s+/g, " ").slice(0, 160),
    };
  } finally {
    leaf.detach();
  }
  return { file: file.path, ids, indexed, blocks, sectionIds, listItemIds, editor, text };
}
