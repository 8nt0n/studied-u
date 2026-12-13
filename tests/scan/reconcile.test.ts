import { describe, expect, it } from "vitest";
import { replaceAnchor } from "../../src/core/anchors/placement";
import type { AtomicStat } from "../../src/core/model/stat";
import { type Block, extractBlocks } from "../../src/core/scan/blocks";
import { approximateSections } from "../../src/core/scan/markdown";
import { applyReconcile, reconcile } from "../../src/core/scan/reconcile";

const scan = (files: Record<string, string>): Block[] =>
  Object.entries(files).flatMap(([path, text]) => extractBlocks({ path, text, ...approximateSections(text) }).blocks);

const SPIRAL = "Das Spiralmodell durchläuft vier Quadranten.";
const WATER = "Beim Wasserfallmodell folgen die Phasen streng aufeinander.";

function statFor(blocks: Block[], anchor: string, extra: Partial<AtomicStat> = {}): AtomicStat {
  const b = blocks.find((x) => x.anchor === anchor)!;
  return {
    id: anchor.slice(3),
    anchor,
    file: b.file,
    text: "Kann …",
    kind: "begriff",
    tier: "core",
    sourceHash: b.hash,
    status: "active",
    created: "2026-10-01",
    ...extra,
  };
}

const before = {
  "A.md": `${SPIRAL} ^su-aaaaaa\n\n${WATER} ^su-bbbbbb\n\nNeuer Absatz ohne Anker hier.`,
  "B.md": "# B\nAnderer Inhalt in Notiz B.",
};
const blocks0 = scan(before);
const stats0 = [statFor(blocks0, "su-aaaaaa"), statFor(blocks0, "su-bbbbbb")];

describe("reconcile", () => {
  it("unchanged blocks and new candidates", () => {
    const r = reconcile(stats0, blocks0);
    expect(r.counts).toMatchObject({ unchanged: 2, candidate: 2, changed: 0, moved: 0, orphaned: 0, duplicate: 0 });
    expect(r.candidates.map((b) => b.text)).toEqual(["Neuer Absatz ohne Anker hier.", "Anderer Inhalt in Notiz B."]);
    expect(applyReconcile(stats0, r.actions)).toEqual(stats0);
  });

  it("an edited block puts the stat into check", () => {
    const r = reconcile(stats0, scan({ ...before, "A.md": before["A.md"].replace("vier", "4") }));
    const a = r.actions.find((x) => x.type === "changed");
    expect(a).toMatchObject({ type: "changed", statId: "aaaaaa", oldHash: stats0[0]!.sourceHash });
    const next = applyReconcile(stats0, r.actions);
    expect(next.map((s) => s.status)).toEqual(["check", "active"]);
    expect(next[0]!.sourceHash).toBe(stats0[0]!.sourceHash);
  });

  it("a paragraph moved to another note keeps its stat and updates the file", () => {
    const moved = scan({
      "A.md": `${SPIRAL} ^su-aaaaaa\n\nNeuer Absatz ohne Anker hier.`,
      "B.md": `# B\nAnderer Inhalt in Notiz B.\n\n## Eingefügt\n${WATER} ^su-bbbbbb`,
    });
    const r = reconcile(stats0, moved);
    expect(r.counts).toMatchObject({ moved: 1, unchanged: 1, orphaned: 0 });
    expect(r.actions.find((x) => x.type === "moved")).toMatchObject({ statId: "bbbbbb", from: "A.md", changed: false });
    const next = applyReconcile(stats0, r.actions);
    expect(next[1]).toMatchObject({ file: "B.md", status: "active" });
  });

  it("moved and edited → check", () => {
    const r = reconcile(stats0, scan({ "A.md": `${SPIRAL} ^su-aaaaaa`, "B.md": `${WATER} Mit Zusatz. ^su-bbbbbb` }));
    expect(r.actions.find((x) => x.type === "moved")).toMatchObject({ changed: true });
    expect(applyReconcile(stats0, r.actions)[1]).toMatchObject({ file: "B.md", status: "check" });
  });

  it("an anchor gone everywhere orphans the stat; coming back restores it", () => {
    const gone = scan({ "A.md": `${SPIRAL} ^su-aaaaaa`, "B.md": "Nur B." });
    const r = reconcile(stats0, gone);
    expect(r.actions.find((x) => x.type === "orphaned")).toEqual({ type: "orphaned", statId: "bbbbbb", anchor: "su-bbbbbb", lastFile: "A.md" });
    const orphaned = applyReconcile(stats0, r.actions);
    expect(orphaned[1]!.status).toBe("orphaned");
    // Already orphaned: nothing new to report.
    expect(reconcile(orphaned, gone).counts.orphaned).toBe(0);
    const back = reconcile(orphaned, scan({ "C.md": `${WATER} ^su-bbbbbb` }));
    expect(back.actions.find((x) => x.type === "restored")).toMatchObject({ statId: "bbbbbb", changed: false });
    expect(applyReconcile(orphaned, back.actions)[1]).toMatchObject({ file: "C.md", status: "active" });
  });

  it("a copied paragraph: the original keeps the anchor, the copy is a duplicate and a candidate", () => {
    const copied = scan({ ...before, "B.md": `Anderer Inhalt in Notiz B.\n\n${SPIRAL} ^su-aaaaaa` });
    const r = reconcile(stats0, copied);
    const dup = r.actions.find((x) => x.type === "duplicate");
    expect(dup).toMatchObject({ anchor: "su-aaaaaa", block: { file: "B.md" }, original: { file: "A.md" } });
    expect(r.counts).toMatchObject({ unchanged: 2, duplicate: 1, moved: 0 });
    expect(r.candidates.some((b) => b.file === "B.md" && b.anchor === "su-aaaaaa")).toBe(true);
    // The copy gets a new ID in place.
    const fixed = replaceAnchor(`Anderer Inhalt in Notiz B.\n\n${SPIRAL} ^su-aaaaaa`, 2, "su-aaaaaa", "su-zzzzzz");
    expect(fixed).toBe(`Anderer Inhalt in Notiz B.\n\n${SPIRAL} ^su-zzzzzz`);
  });

  it("copy moved away and original edited: the copy in the known note wins", () => {
    // Original note A still has the (edited) block; another note has an exact copy.
    const r = reconcile(stats0, scan({ "A.md": `${SPIRAL} Edit. ^su-aaaaaa\n\n${WATER} ^su-bbbbbb`, "Z.md": `${SPIRAL} ^su-aaaaaa` }));
    expect(r.actions.find((x) => x.type === "changed")).toMatchObject({ statId: "aaaaaa" });
    expect(r.actions.find((x) => x.type === "duplicate")).toMatchObject({ block: { file: "Z.md" } });
  });

  it("several stats on one anchor are handled one by one", () => {
    const stats = [...stats0, statFor(blocks0, "su-aaaaaa", { id: "second" })];
    const r = reconcile(stats, scan({ ...before, "A.md": before["A.md"].replace("vier", "4") }));
    expect(r.actions.filter((x) => x.type === "changed").map((x) => "statId" in x && x.statId)).toEqual(["aaaaaa", "second"]);
  });

  it("archived stats only follow their anchor", () => {
    const stats = [statFor(blocks0, "su-aaaaaa", { status: "archived" })];
    const edited = scan({ "B.md": `${SPIRAL} anders ^su-aaaaaa` });
    expect(applyReconcile(stats, reconcile(stats, edited).actions)[0]).toMatchObject({ file: "B.md", status: "archived" });
    expect(reconcile(stats, scan({ "B.md": "leer" })).counts.orphaned).toBe(0);
  });

  it("untracked anchors are reported, not proposed", () => {
    const r = reconcile([], blocks0);
    expect(r.counts).toMatchObject({ untracked: 2, candidate: 2 });
  });

  it("skips flashcards, short blocks and non-extractable notes", () => {
    const b = scan({
      "Karten.md": "#flashcards/X\n\nFrage hier::Antwort hier\n\nKurz\n\nEin längerer Absatz ohne Karte.",
      "Studied.u/Skills.md": "Kann Brüche kürzen und erweitern.",
    });
    const r = reconcile([], b, { extractable: (x) => !x.file.startsWith("Studied.u/") });
    expect(r.candidates.map((x) => x.text)).toEqual(["Ein längerer Absatz ohne Karte."]);
  });
});

describe("verify-orphaned stats (Phase 1 leftover)", () => {
  it("stay orphaned when their unchanged paragraph moves to another note; an edit brings them back", () => {
    const stats = [statFor(blocks0, "su-bbbbbb", { status: "orphaned", orphanReason: "verify" })];
    const moved = reconcile(stats, scan({ "C.md": `${WATER} ^su-bbbbbb` }));
    const after = applyReconcile(stats, moved.actions)[0]!;
    expect(after).toMatchObject({ file: "C.md", status: "orphaned", orphanReason: "verify" });
    const edited = reconcile([after], scan({ "C.md": `${WATER} Neu. ^su-bbbbbb` }));
    expect(applyReconcile([after], edited.actions)[0]).toMatchObject({ file: "C.md", status: "check" });
  });
});
