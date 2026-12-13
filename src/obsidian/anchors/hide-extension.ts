// CodeMirror 6 extension that hides ` ^su-xxxxxx` markers in the editor (Live Preview and source mode) unless the
// cursor/selection touches that line (plan §3.1). Reading view hides block IDs by itself.
// Register with `plugin.registerEditorExtension(anchorHideExtension())`.

import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { findAnchorInLine } from "../../core/anchors/anchor-id";

const hidden = Decoration.replace({});

function selectedLines(view: EditorView): Set<number> {
  const lines = new Set<number>();
  for (const range of view.state.selection.ranges) {
    const first = view.state.doc.lineAt(range.from).number;
    const last = view.state.doc.lineAt(range.to).number;
    for (let n = first; n <= last; n++) lines.add(n);
  }
  return lines;
}

export function buildAnchorDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const active = selectedLines(view);
  const { doc } = view.state;
  let lastLine = 0; // two visible ranges can touch the same line; RangeSetBuilder needs sorted, unique ranges
  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = doc.lineAt(pos);
      // Cheap pre-check before the regex: every marker contains "^su-".
      if (line.number > lastLine && !active.has(line.number) && line.text.includes("^su-")) {
        const match = findAnchorInLine(line.text);
        if (match && match.to > match.from) builder.add(line.from + match.from, line.from + match.to, hidden);
      }
      lastLine = line.number;
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

export function anchorHideExtension() {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildAnchorDecorations(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildAnchorDecorations(update.view);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
