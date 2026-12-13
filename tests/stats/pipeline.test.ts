import { describe, expect, it } from "vitest";
import { generateAnchorId } from "../../src/core/anchors/anchor-id";
import { insertAnchor, replaceAnchor } from "../../src/core/anchors/placement";
import { fixedClock } from "../../src/core/clock";
import { cardKeys } from "../../src/core/import/cards";
import { defaultSharedSettings } from "../../src/core/model/settings";
import { extractBlocks, type NoteBlocks } from "../../src/core/scan/blocks";
import { approximateSections } from "../../src/core/scan/markdown";
import { SchemaVersionError } from "../../src/core/storage/json";
import { MemoryStorage } from "../../src/core/storage/memory";
import { LogWriter } from "../../src/core/storage/log";
import { EXTRACT_IDLE_MS, StatsPipeline } from "../../src/core/stats/pipeline";
import { detectSubjects } from "../../src/core/subjects";
import { fakeRouter, type FakeAnswer } from "./helpers";

const NOTE = "Fächer/👨‍💻 Informatik/2️⃣ Software-Engineering/Spiralmodell.md";
const TEXT = [
  "# Spiralmodell",
  "> Auftrag 2.1: Lies den Text auf Seite 4.",
  "",
  "Das Spiralmodell durchläuft vier Quadranten: Ziele, Risiken, Entwicklung, Planung.",
  "",
  "| Phase | Inhalt |",
  "|---|---|",
  "| 1 | Ziele |",
  "",
  "#flashcards/Informatik/Spiralmodell",
  "",
  "Was sind die Quadranten des Spiralmodells?::Ziele, Risiken, Entwicklung, Planung",
].join("\n");

function world(script: Record<string, FakeAnswer[]>, opts: { main?: boolean; storage?: MemoryStorage; provider?: "gemini" | "deepseek"; idleMs?: number } = {}) {
  const files = new Map<string, string>([[NOTE, TEXT]]);
  const storage = opts.storage ?? new MemoryStorage();
  let rnd = 0;
  const random = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const scanAll = () => {
    const m = new Map<string, NoteBlocks>();
    for (const [p, t] of files) m.set(p, extractBlocks({ path: p, text: t, ...approximateSections(t) }));
    return m;
  };
  // `freeze()` makes the scan lag behind the files (as the scanner's debounce does) until `thaw()`.
  let frozen: Map<string, NoteBlocks> | null = null;
  const notes = () => frozen ?? scanAll();
  const subjects = detectSubjects([...files.keys()], defaultSharedSettings());
  const { router, calls } = fakeRouter(script, opts.provider);
  let main = opts.main ?? true;
  const writes: string[] = [];
  const p = new StatsPipeline({
    storage,
    deviceId: "laptop1",
    router,
    notes,
    subjects: () => subjects,
    isMain: () => main,
    clock: fixedClock("2026-10-25T12:00:00Z"),
    random,
    // Most tests check what extraction does, not when: no idle wait (beta.7 A1 is tested below).
    extractIdleMs: opts.idleMs ?? 0,
    anchors: {
      write: async (block, taken) => {
        if (!main) throw new Error("not main");
        const id = generateAnchorId(random, taken as Set<string>);
        files.set(block.file, insertAnchor(files.get(block.file)!, block, id));
        writes.push(id);
        return id;
      },
      reanchor: async (a, taken) => {
        const id = generateAnchorId(random, taken as Set<string>);
        files.set(a.block.file, replaceAnchor(files.get(a.block.file)!, a.block.markerLine!, a.anchor, id));
        return id;
      },
    },
  });
  return { p, files, storage, calls, writes, setMain: (v: boolean) => (main = v), freeze: () => (frozen = scanAll()), thaw: () => (frozen = null) };
}

const blocksOf = (files: Map<string, string>) => extractBlocks({ path: NOTE, text: files.get(NOTE)!, ...approximateSections(files.get(NOTE)!) }).blocks;

/** The model's answer: one stat for the paragraph (b2), one for the table (b3), the card linked to b2.1. */
const EXTRACTED = {
  blocks: [
    { id: "b2", stats: [{ text: "Kann die vier Quadranten des Spiralmodells nennen und erklären", kind: "ablauf", tier: "core" }] },
    { id: "b3", stats: [{ text: "Weiß, dass die erste Phase des Spiralmodells die Ziele festlegt", kind: "fakt", tier: "detail" }] },
  ],
  cards: [{ id: "c1", stats: ["b2.1"] }],
};

describe("StatsPipeline", () => {
  it("extract → inbox (survives a restart) → accept writes anchors, stats, card links and queues grouping", async () => {
    const w = world({ extract_stats: [EXTRACTED], group_topics: [(r: { prompt: string }) => (expect(r.prompt).toContain("- Spiralmodell"), { stats: [{ id: "s1", path: ["Vorgehensmodelle", "Spiralmodell"] }, { id: "s2", path: ["Vorgehensmodelle", "Spiralmodell"] }] })] });
    await w.p.init();
    expect((await w.p.candidates(NOTE)).map((b) => b.kind)).toEqual(["blockquote", "paragraph", "table"]);
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    expect(w.calls[0]!.prompt).toContain("[c1] Q: Was sind die Quadranten des Spiralmodells?");
    // The instruction block got nothing and is remembered; nothing is proposed again.
    const inbox = (await w.p.inbox.get(NOTE))!;
    expect(inbox.blocks.map((b) => b.kind)).toEqual(["paragraph", "table"]);
    expect(Object.values(inbox.seen)).toEqual(["empty"]);
    expect(await w.p.candidates(NOTE)).toEqual([]);

    // A new pipeline on the same storage (plugin restart) sees the proposals.
    const w2 = world({ group_topics: [{ stats: [{ id: "s1", path: ["Vorgehensmodelle", "Spiralmodell"] }, { id: "s2", path: ["Vorgehensmodelle", "Spiralmodell"] }] }] }, { storage: w.storage });
    await w2.p.init();
    expect((await w2.p.inbox.list()).map((n) => n.blocks.length)).toEqual([2]);
    const r = await w2.p.accept(NOTE);
    expect(r.stale).toEqual([]);
    expect(r.created.map((s) => s.text)).toEqual(["Kann die vier Quadranten des Spiralmodells nennen und erklären", "Weiß, dass die erste Phase des Spiralmodells die Ziele festlegt"]);
    // Anchors in the note: inline for the paragraph, own line with blank lines for the table.
    const text = w2.files.get(NOTE)!;
    expect(text).toMatch(/Planung\. \^su-[a-z0-9]{6}\n/);
    expect(text).toMatch(/\| 1 \| Ziele \|\n\n\^su-[a-z0-9]{6}\n\n#flashcards/);
    const [s1, s2] = r.created;
    expect(s1!.id).toBe(s1!.anchor.slice(3));
    expect(s1).toMatchObject({ subject: "informatik", area: "software-engineering", status: "active", file: NOTE });
    const key = cardKeys(NOTE, extractBlocks({ path: NOTE, text: TEXT, ...approximateSections(TEXT) }).cards)[0]!;
    expect(w2.p.stats.cardLinks).toEqual({ [key]: [s1!.id] });
    expect((await w2.p.inbox.get(NOTE))!.blocks).toEqual([]);
    await w2.p.queue.idle();
    const topics = await w2.p.topics.get();
    expect(topics.assignments[s1!.id]).toEqual({ subject: "informatik", area: "software-engineering", path: ["Vorgehensmodelle", "Spiralmodell"] });
    expect(topics.assignments[s2!.id]).toBeDefined();
    // A move in the Stats view is a topic_override log event, replayed on top.
    await new LogWriter(w2.storage, "tablet1").append({ ev: "topic_override", stat: s1!.id, topic: "informatik/software-engineering/Risiko" });
    expect((await w2.p.effectiveTopics())[s1!.id]!.path).toEqual(["Risiko"]);
    // Reconcile after accept: everything unchanged, no new candidates.
    const rec = await w2.p.reconcileAll();
    expect(rec.counts).toMatchObject({ unchanged: 2, changed: 0, untracked: 0 });
    expect(await w2.p.candidates(NOTE)).toEqual([]);
  });

  it("consolidation: a merged stat reaches the Review inbox on a valid block and accept keeps its card link", async () => {
    const three = {
      blocks: [
        { id: "b2", stats: [{ text: "Kann die Quadranten des Spiralmodells nennen", kind: "ablauf", tier: "core" }] },
        { id: "b3", stats: [{ text: "Kann den ersten Quadranten nennen", kind: "fakt", tier: "core" }, { text: "Weiß, dass der Plan zuletzt kommt", kind: "fakt", tier: "core" }] },
      ],
      cards: [{ id: "c1", stats: ["b3.1"] }],
    };
    const merged = { stats: [{ text: "Kann die Quadranten des Spiralmodells mit ihrer Reihenfolge nennen", kind: "ablauf", tier: "core", from: ["p1", "p2", "p3"], anchor: "p1" }] };
    const w = world({ extract_stats: [three], consolidate_stats: [merged], group_topics: [{ stats: [] }] }, { provider: "deepseek" });
    await w.p.init();
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    expect(w.calls.map((c) => c.job)).toEqual(["extract_stats", "consolidate_stats"]);
    const inbox = (await w.p.inbox.get(NOTE))!;
    expect(inbox.blocks.map((b) => [b.kind, b.stats.length])).toEqual([["paragraph", 1]]);
    expect(inbox.cardLinks[0]!.proposed).toEqual([{ block: inbox.blocks[0]!.hash, index: 0 }]);
    const r = await w.p.accept(NOTE);
    expect(r.stale).toEqual([]);
    const key = cardKeys(NOTE, extractBlocks({ path: NOTE, text: TEXT, ...approximateSections(TEXT) }).cards)[0]!;
    expect(w.p.stats.cardLinks).toEqual({ [key]: [r.created[0]!.id] });
    expect(w.files.get(NOTE)).toContain(`Planung. ^su-${r.created[0]!.id}`);
    await w.p.queue.idle();
  });

  it("importProposals (dev replay) matches blocks by hash and drops unknown ones", async () => {
    const w = world({});
    await w.p.init();
    const [, para] = await w.p.candidates(NOTE);
    const ghost = { ...para!, hash: "deadbeefdeadbe", text: "nicht mehr da" };
    const r = await w.p.importProposals(NOTE, {
      sent: [para!, ghost],
      stats: new Map([
        [para!.hash, [{ text: "Kann die vier Quadranten des Spiralmodells nennen", kind: "ablauf", tier: "core" }]],
        [ghost.hash, [{ text: "Weiß nichts", kind: "fakt", tier: "detail" }]],
      ]),
      cardLinks: [{ card: "x#1", question: "?", existing: [], proposed: [{ block: ghost.hash, index: 0 }] }],
    });
    expect(r).toEqual({ matched: 1, missing: 1, stats: 1 });
    const inbox = (await w.p.inbox.get(NOTE))!;
    expect(inbox.blocks.map((b) => b.hash)).toEqual([para!.hash]);
    expect(inbox.cardLinks).toEqual([]);
    expect(w.calls).toEqual([]);
    w.setMain(false);
    await expect(w.p.importProposals(NOTE, { sent: [], stats: new Map(), cardLinks: [] })).rejects.toThrow();
  });

  it("rejected blocks are not proposed again until their text changes", async () => {
    const w = world({ extract_stats: [EXTRACTED, { blocks: [{ id: "b1", stats: [{ text: "Kann die vier Phasen des Spiralmodells nennen", kind: "ablauf", tier: "core" }] }], cards: [] }] });
    await w.p.init();
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    const para = (await w.p.inbox.get(NOTE))!.blocks[0]!;
    await w.p.reject(NOTE, para.hash);
    await w.p.edit(NOTE, (await w.p.inbox.get(NOTE))!.blocks[0]!.hash, []);
    expect(await w.p.candidates(NOTE)).toEqual([]);
    w.files.set(NOTE, TEXT.replace("vier Quadranten", "vier Phasen"));
    expect((await w.p.candidates(NOTE)).map((b) => b.kind)).toEqual(["paragraph"]);
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    expect(w.calls[1]!.prompt).toContain("[b1] Das Spiralmodell durchläuft vier Phasen");
    expect((await w.p.inbox.get(NOTE))!.blocks.map((b) => b.stats[0]!.text)).toEqual(["Kann die vier Phasen des Spiralmodells nennen"]);
  });

  it("an edited anchored block is verified: keep, reword, orphan (not restored until edited again)", async () => {
    const w = world({ extract_stats: [EXTRACTED], group_topics: [{ stats: [] }, { stats: [] }] });
    await w.p.init();
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    const { created } = await w.p.accept(NOTE);
    await w.p.queue.idle();
    const [s1, s2] = created;

    const script = (answers: FakeAnswer[]) => {
      (w.p as unknown as { o: { router: unknown } }).o.router = fakeRouter({ verify_stat: answers, extract_stats: [] }).router;
    };
    // Paragraph edited → check → reword.
    script([{ stats: [{ id: "s1", action: "reword", text: "Kann die vier Quadranten des Spiralmodells in der richtigen Reihenfolge nennen" }], add: [] }]);
    w.files.set(NOTE, w.files.get(NOTE)!.replace("Planung.", "Planung (im Uhrzeigersinn)."));
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    expect(w.p.stats.get(s1!.id)).toMatchObject({ status: "active", text: "Kann die vier Quadranten des Spiralmodells in der richtigen Reihenfolge nennen" });
    expect(w.p.stats.get(s1!.id)!.sourceHash).toBe(blocksOf(w.files).find((b) => b.anchor === s1!.anchor)!.hash);

    // Table replaced → orphan; reconcile does not restore it while the text stays.
    script([{ stats: [{ id: "s1", action: "orphan" }], add: [{ text: "Kann die Risikoanalyse im Spiralmodell erklären", kind: "methode", tier: "core" }] }]);
    w.files.set(NOTE, w.files.get(NOTE)!.replace("| 1 | Ziele |", "| 2 | Risiken |"));
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    expect(w.p.stats.get(s2!.id)).toMatchObject({ status: "orphaned", orphanReason: "verify" });
    expect((await w.p.inbox.get(NOTE))!.blocks).toEqual([expect.objectContaining({ anchor: s2!.anchor, stats: [expect.objectContaining({ text: "Kann die Risikoanalyse im Spiralmodell erklären" })] })]);
    await w.p.reconcileAll();
    expect(w.p.stats.get(s2!.id)!.status).toBe("orphaned");
    // Accepting the addition for an anchored block writes no new anchor.
    const before = w.writes.length;
    const acc = await w.p.accept(NOTE);
    expect(w.writes.length).toBe(before);
    expect(acc.created[0]).toMatchObject({ anchor: s2!.anchor, text: "Kann die Risikoanalyse im Spiralmodell erklären" });
    expect(acc.created[0]!.id).not.toBe(s2!.id);

    // Anchor removed from the note → orphaned (gone), history kept.
    w.files.set(NOTE, w.files.get(NOTE)!.replace(` ^${s1!.anchor}`, ""));
    script([]);
    await w.p.reconcileAll();
    expect(w.p.stats.get(s1!.id)).toMatchObject({ status: "orphaned", orphanReason: "gone" });
    expect(w.p.stats.stats).toHaveLength(3);
  });

  it("a stale proposal is dropped on accept and the note is extracted again", async () => {
    const w = world({ extract_stats: [EXTRACTED, { blocks: [], cards: [] }] });
    await w.p.init();
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    w.files.set(NOTE, TEXT.replace("vier Quadranten", "4 Quadranten"));
    const r = await w.p.accept(NOTE);
    expect(r.stale).toHaveLength(1);
    expect(r.created).toHaveLength(1);
    await w.p.queue.idle();
    expect(w.calls.filter((c) => c.job === "extract_stats")).toHaveLength(2);
  });

  it("other devices compute but never write or run jobs", async () => {
    const w = world({}, { main: false });
    await w.p.init();
    const r = await w.p.reconcileAll();
    expect(r.counts.candidate).toBeGreaterThan(0);
    await w.p.onNotesChanged([NOTE]);
    expect(await w.p.extractAll()).toBe(0);
    expect(w.calls).toEqual([]);
    expect([...w.storage.files.keys()]).toEqual([]);
  });

  it("extractAll queues bulk jobs that wait for off-peak when DeepSeek is used", async () => {
    const storage = new MemoryStorage();
    const w = world({ extract_stats: [EXTRACTED] }, { storage });
    (w.p as unknown as { o: { deferBulk: () => boolean } }).o.deferBulk = () => true;
    await w.p.init();
    // 12:00 UTC Sunday is off-peak: runs at once.
    expect(await w.p.extractAll()).toBe(1);
    await w.p.queue.idle();
    expect(w.calls).toHaveLength(1);
  });
});

describe("StatsPipeline review fixes", () => {
  it("accept with a scan that lags behind the note keeps the proposal and never writes at shifted lines", async () => {
    const w = world({ extract_stats: [EXTRACTED], group_topics: [{ stats: [] }] });
    await w.p.init();
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    // Two lines are typed at the top; the debounced rescan has not run yet.
    w.freeze();
    const edited = ["Neu oben", "", TEXT].join("\n");
    w.files.set(NOTE, edited);
    const r = await w.p.accept(NOTE);
    expect(r.created).toEqual([]);
    expect(r.retry).toHaveLength(2);
    expect(r.stale).toEqual([]);
    expect(w.files.get(NOTE)).toBe(edited);
    expect((await w.p.inbox.get(NOTE))!.blocks).toHaveLength(2);
    // After the rescan the same accept lands the anchors on the right blocks.
    w.thaw();
    const r2 = await w.p.accept(NOTE);
    expect(r2.created).toHaveLength(2);
    expect(w.files.get(NOTE)).toMatch(/Planung\. \^su-[a-z0-9]{6}\n/);
    expect(w.files.get(NOTE)).toMatch(/\| 1 \| Ziele \|\n\n\^su-[a-z0-9]{6}\n\n#flashcards/);
  });

  it("a renamed note keeps its inbox (edits, seen) and is not extracted again", async () => {
    const w = world({ extract_stats: [EXTRACTED], group_topics: [{ stats: [] }] });
    await w.p.init();
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    const [para] = (await w.p.inbox.get(NOTE))!.blocks;
    await w.p.edit(NOTE, para!.hash, [{ text: "Eigene Formulierung", kind: "ablauf", tier: "core" }]);
    const NEW = NOTE.replace("Spiralmodell.md", "Spiralmodell (Boehm).md");
    w.files.set(NEW, w.files.get(NOTE)!);
    w.files.delete(NOTE);
    expect(await w.p.renamePath(NOTE, NEW)).toBe(1);
    expect(await w.p.inbox.get(NOTE)).toBeNull();
    const moved = (await w.p.inbox.get(NEW))!;
    expect(moved.file).toBe(NEW);
    expect(moved.blocks).toHaveLength(2);
    expect(Object.values(moved.seen)).toEqual(["empty"]);
    expect(moved.cardLinks.every((l) => l.card.startsWith(`${NEW}#`))).toBe(true);
    // Nothing new to extract under the new path.
    expect(await w.p.candidates(NEW)).toEqual([]);
    const r = await w.p.accept(NEW);
    expect(r.stale).toEqual([]);
    expect(r.created.map((s) => s.text)).toContain("Eigene Formulierung");
    expect(r.created.every((s) => s.file === NEW)).toBe(true);
    await w.p.queue.idle();
    expect(w.calls.filter((c) => c.job === "extract_stats")).toHaveLength(1);
  });

  it("accept under the old path (renamed on another device) finds the note by block hashes", async () => {
    const w = world({ extract_stats: [EXTRACTED], group_topics: [{ stats: [] }] });
    await w.p.init();
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    const NEW = NOTE.replace("Spiralmodell.md", "Spirale.md");
    w.files.set(NEW, w.files.get(NOTE)!);
    w.files.delete(NOTE);
    const r = await w.p.accept(NOTE);
    expect(r.file).toBe(NEW);
    expect(r.stale).toEqual([]);
    expect(r.created).toHaveLength(2);
    expect(await w.p.inbox.get(NOTE)).toBeNull();
    expect((await w.p.inbox.get(NEW))!.blocks).toEqual([]);
  });

  it("blocks with a foreign block ID are no candidates", async () => {
    const w = world({});
    w.files.set(NOTE, TEXT.replace("Entwicklung, Planung.", "Entwicklung, Planung. ^my-id"));
    await w.p.init();
    expect((await w.p.candidates(NOTE)).map((b) => b.kind)).toEqual(["blockquote", "table"]);
    const rec = await w.p.reconcileAll();
    expect(rec.candidates.map((b) => b.kind)).toEqual(["blockquote", "table"]);
  });

  it("a device that becomes main starts from the stats.json the old main wrote", async () => {
    const storage = new MemoryStorage();
    // Tablet starts first (empty data folder, not main), then the laptop accepts proposals.
    const tablet = world({}, { main: false, storage });
    await tablet.p.init();
    const laptop = world({ extract_stats: [EXTRACTED], group_topics: [{ stats: [] }] }, { storage });
    await laptop.p.init();
    await laptop.p.onNotesChanged([NOTE]);
    await laptop.p.queue.idle();
    const { created } = await laptop.p.accept(NOTE);
    await laptop.p.queue.idle();
    expect(created).toHaveLength(2);
    // Main role moves to the tablet (the tablet's notes have synced too).
    laptop.setMain(false);
    tablet.files.set(NOTE, laptop.files.get(NOTE)!);
    tablet.setMain(true);
    await tablet.p.refresh();
    expect(tablet.p.stats.stats.map((s) => s.id).sort()).toEqual(created.map((s) => s.id).sort());
    const rec = await tablet.p.reconcileAll();
    expect(rec.counts).toMatchObject({ unchanged: 2, untracked: 0, orphaned: 0 });
    expect(Object.keys((await tablet.p.topics.get()).assignments)).toEqual(Object.keys((await laptop.p.topics.get()).assignments));
  });
});

describe("init with an unreadable stats.json (Phase 1 leftover)", () => {
  it("does not throw: loadError says why and the queue stays idle", async () => {
    const storage = new MemoryStorage();
    await storage.writeText("stats.json", JSON.stringify({ version: 99, data: { stats: [] } }));
    const { p } = world({}, { storage });
    await expect(p.init()).resolves.toBeUndefined();
    expect(p.loadError).toBeInstanceOf(SchemaVersionError);
    expect(p.loadError?.message).toMatch(/schema version 99/);
  });
});

describe("StatsPipeline beta.7", () => {
  it("A1: an edit queues extraction for when the note was left alone 10 minutes; Extract now runs it at once", async () => {
    const w = world({ extract_stats: [EXTRACTED] }, { idleMs: EXTRACT_IDLE_MS });
    await w.p.init();
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    expect(w.calls).toHaveLength(0);
    expect(w.p.queue.find(`extract:${NOTE}`)).toMatchObject({ status: "queued", notBefore: "2026-10-25T12:10:00.000Z" });
    await w.p.queueExtract(NOTE, false);
    await w.p.queue.idle();
    expect(w.calls).toHaveLength(1);
  });
  it("A2b: a declined extraction marks the sent blocks as seen, ends done and is not sent again", async () => {
    const w = world({ extract_stats: [{ fail: "declined", detail: "nur Aufgaben" }] });
    await w.p.init();
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    expect(w.calls).toHaveLength(1);
    expect(w.p.queue.snapshot()).toMatchObject({ failed: 0, done: 1 });
    expect(Object.values((await w.p.inbox.get(NOTE))!.seen)).toEqual(["empty", "empty", "empty"]);
    expect(await w.p.candidates(NOTE)).toEqual([]);
    await w.p.onNotesChanged([NOTE]);
    await w.p.queue.idle();
    expect(w.calls).toHaveLength(1);
  });
});
