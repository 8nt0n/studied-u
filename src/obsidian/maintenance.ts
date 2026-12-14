// "Remove all stat IDs (^su-…) from the vault" (plan §3.1): dry-run count first, then strip with vault.process.
// Stats are not deleted: they become orphaned at the next scan (history kept) and come back if the IDs return.

import { type App, Modal, Notice, requireApiVersion, Setting, type TFile } from "obsidian";
import { stripAnchors } from "../core/anchors/strip";
import { tr } from "../core/i18n";

export interface AnchorCount {
  files: { file: TFile; count: number }[];
  total: number;
}

/** Dry run: how many markers each note has (reads only). */
export async function countVaultAnchors(app: App): Promise<AnchorCount> {
  const files: AnchorCount["files"] = [];
  let total = 0;
  for (const file of app.vault.getMarkdownFiles()) {
    const text = await app.vault.cachedRead(file);
    if (!text.includes("^su-")) continue;
    const { count } = stripAnchors(text);
    if (count) {
      files.push({ file, count });
      total += count;
    }
  }
  return { files, total };
}

export async function removeVaultAnchors(app: App, files: readonly TFile[]): Promise<number> {
  let removed = 0;
  for (const file of files)
    await app.vault.process(file, (text) => {
      const r = stripAnchors(text);
      removed += r.count;
      return r.text;
    });
  return removed;
}

/** Command flow: count, ask, remove. `isMain` guards the write. */
export async function removeAllAnchorsCommand(app: App, isMain: boolean): Promise<void> {
  const count = await countVaultAnchors(app);
  if (!count.total) {
    new Notice(tr("Studied.u: no Studied.u IDs in the vault."));
    return;
  }
  if (!isMain) {
    new Notice(tr("Studied.u: {n} IDs in {n2} notes. Only the main device may remove them (plugin settings).", { n: count.total, n2: count.files.length }));
    return;
  }
  new ConfirmModal(app, tr("Remove {n} Studied.u IDs from {n2} notes?", { n: count.total, n2: count.files.length }), tr("Only the \" ^su-…\" markers (and the blank line Studied.u added before own-line markers) are removed. Stats keep their history and become orphaned."), async () => {
    const n = await removeVaultAnchors(app, count.files.map((f) => f.file));
    new Notice(tr("Studied.u: removed {n} IDs.", { n }));
  }).open();
}

class ConfirmModal extends Modal {
  constructor(
    app: App,
    private readonly title: string,
    private readonly text: string,
    private readonly onConfirm: () => Promise<void>,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.setTitle(this.title);
    this.contentEl.createEl("p", { text: this.text });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText(tr("Cancel")).onClick(() => this.close()))
      .addButton((b) => {
        b.setButtonText(tr("Remove")).onClick(() => {
          this.close();
          void this.onConfirm().catch((e: unknown) => new Notice(tr("Studied.u: removing IDs failed: {0}", { "0": String(e) })));
        });
        // What the deprecated setWarning() does: setDestructive().setCta() since Obsidian 1.13, this class before
        if (requireApiVersion("1.13.0")) b.setDestructive().setCta();
        else b.buttonEl.addClass("mod-warning");
      });
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
