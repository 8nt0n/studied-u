import { describe, expect, it } from "vitest";
import type { AtomicStat } from "../../src/core/model/stat";
import { MemoryStorage } from "../../src/core/storage/memory";
import { StatsStore, STATS_PATH, NotMainDeviceError, StatsConflictError } from "../../src/core/stats/store";
import { effectiveTopics, parseTopicId, topicId, topicTree, TopicsStore, cleanTopicPath, existingPaths } from "../../src/core/stats/topics";
import { emptyInbox, editProposal, markAccepted, mergeExtraction, rejectBlock, skipHashes, InboxStore, inboxPath } from "../../src/core/stats/inbox";
import { extractBlocks } from "../../src/core/scan/blocks";
import { approximateSections } from "../../src/core/scan/markdown";

const stat = (id: string, extra: Partial<AtomicStat> = {}): AtomicStat => ({
  id,
  anchor: `su-${id}`,
  file: "A.md",
  text: `Kann ${id} erklären`,
  kind: "begriff",
  tier: "core",
  sourceHash: "h",
  status: "active",
  created: "2026-10-25T10:00:00.000Z",
  ...extra,
});

describe("StatsStore", () => {
  it("round-trips stats.json with card links; only the main device saves", async () => {
    const storage = new MemoryStorage();
    let main = false;
    const s = new StatsStore(storage, () => main);
    await s.add([stat("aaaaaa"), stat("bbbbbb", { status: "orphaned", orphanReason: "gone" })]);
    await s.linkCard("A.md#x", ["aaaaaa", "aaaaaa"]);
    await expect(s.save()).rejects.toBeInstanceOf(NotMainDeviceError);
    main = true;
    expect(await s.save()).toBe(true);
    expect(await s.save()).toBe(false);
    const again = new StatsStore(storage, () => false);
    await again.load();
    expect(again.stats.map((x) => x.id)).toEqual(["aaaaaa", "bbbbbb"]);
    expect(again.get("bbbbbb")).toMatchObject({ status: "orphaned", orphanReason: "gone" });
    expect(again.cardLinks).toEqual({ "A.md#x": ["aaaaaa"] });
    expect(JSON.parse(storage.files.get(STATS_PATH)!).version).toBe(1);
  });
  it("ids are never reused and applyReconcile keeps orphaned stats", async () => {
    const s = new StatsStore(new MemoryStorage(), () => true);
    await s.add([stat("aaaaaa")]);
    await expect(s.add([stat("aaaaaa")])).rejects.toThrow(/taken/);
    const changed = await s.applyReconcile([{ type: "orphaned", statId: "aaaaaa", anchor: "su-aaaaaa", lastFile: "A.md" }]);
    expect(changed).toEqual(["aaaaaa"]);
    expect(s.stats).toHaveLength(1);
    expect(s.get("aaaaaa")).toMatchObject({ status: "orphaned", orphanReason: "gone" });
    await s.update("aaaaaa", { orphanReason: undefined, status: "active" });
    expect(s.get("aaaaaa")!.orphanReason).toBeUndefined();
  });
});

describe("topics", () => {
  const a = { subject: "info", area: "se", path: ["Vorgehensmodelle", "Spiralmodell"] };
  it("topic ids are self-describing", () => {
    expect(topicId(a)).toBe("info/se/Vorgehensmodelle › Spiralmodell");
    expect(parseTopicId(topicId(a))).toEqual(a);
    expect(parseTopicId(topicId({ ...a, area: null }))).toEqual({ ...a, area: null });
    expect(parseTopicId("nope")).toBeNull();
    expect(cleanTopicPath([" A / B ", "", "C", "D", "E"])).toEqual(["A B", "C", "D"]);
  });
  it("overrides replay on top of the AI grouping; null goes back", () => {
    const file = { assignments: { s1: a, s2: a }, groupedAt: {} };
    const moved = topicId({ ...a, path: ["Agile Methoden", "Scrum"] });
    const eff = effectiveTopics(file, [
      { stat: "s1", topic: moved },
      { stat: "s2", topic: moved },
      { stat: "s2", topic: null },
      { stat: "s3", topic: "garbage" },
    ]);
    expect(eff.s1!.path).toEqual(["Agile Methoden", "Scrum"]);
    expect(eff.s2!.path).toEqual(a.path);
    expect(eff.s3).toBeUndefined();
    const tree = topicTree(eff, "info", "se");
    expect(tree.map((n) => n.name)).toEqual(["Agile Methoden", "Vorgehensmodelle"]);
    expect(tree[1]!.children[0]).toMatchObject({ name: "Spiralmodell", statIds: ["s2"], id: topicId(a) });
  });
  it("setGroup merges or replaces one Lernbereich", async () => {
    const t = new TopicsStore(new MemoryStorage(), () => true);
    await t.setGroup("info", "se", { s1: ["X"], s2: ["Y", "Z"] }, "t1", false);
    await t.setGroup("info", "pm", { s9: ["P"] }, "t1", false);
    await t.setGroup("info", "se", { s1: ["X2"] }, "t2", true);
    const f = await t.get();
    expect(Object.keys(f.assignments).sort()).toEqual(["s1", "s9"]);
    expect(existingPaths(f, "info", "se")).toEqual([["X2"]]);
    expect(f.groupedAt["info/se"]).toBe("t2");
    await expect(new TopicsStore(new MemoryStorage(), () => false).setGroup("a", null, {}, "t", false)).rejects.toThrow(/main device/);
  });
});

describe("inbox", () => {
  const text = "# H\nErster Absatz über Begriffe.\n\nZweiter Absatz über mehr.\n\nDritter Absatz ohne Inhalt.";
  const blocks = extractBlocks({ path: "A.md", text, ...approximateSections(text) }).blocks;
  const [b1, b2, b3] = blocks;
  const st = (t: string) => ({ text: t, kind: "begriff" as const, tier: "core" as const });

  it("merge keeps proposals, remembers empty blocks, drops stale ones", () => {
    let n = mergeExtraction(emptyInbox("A.md", "info", null), {
      sent: [b1!, b2!, b3!],
      stats: new Map([[b1!.hash, [st("Kann A"), st("Kann B")]], [b2!.hash, [st("Kann C")]]]),
      cardLinks: [{ card: "A.md#c", question: "Q", existing: [], proposed: [{ block: b2!.hash, index: 0 }] }],
      current: new Set(blocks.map((b) => b.hash)),
      at: "t",
    });
    expect(n.blocks.map((b) => b.hash)).toEqual([b1!.hash, b2!.hash]);
    expect(n.seen).toEqual({ [b3!.hash]: "empty" });
    expect(skipHashes(n)).toEqual(new Set([b1!.hash, b2!.hash, b3!.hash]));
    n = rejectBlock(n, b2!.hash);
    expect(n.seen[b2!.hash]).toBe("rejected");
    expect(n.cardLinks[0]!.proposed).toEqual([]);
    n = editProposal(n, b1!.hash, [st("Kann A2")]);
    expect(n.blocks[0]!.stats).toEqual([st("Kann A2")]);
    // b1 vanished from the note: its pending proposal is stale on the next merge.
    const m = mergeExtraction(n, { sent: [], stats: new Map(), cardLinks: [], current: new Set([b2!.hash]), at: "t2" });
    expect(m.blocks).toEqual([]);
    expect(m.cardLinks).toEqual([]);
  });
  it("markAccepted resolves card links to the new stat ids", () => {
    const n = mergeExtraction(emptyInbox("A.md", "info", null), {
      sent: [b1!, b2!],
      stats: new Map([[b1!.hash, [st("Kann A"), st("Kann B")]], [b2!.hash, [st("Kann C")]]]),
      cardLinks: [
        { card: "c1", question: "", existing: ["old"], proposed: [{ block: b1!.hash, index: 1 }] },
        { card: "c2", question: "", existing: [], proposed: [{ block: b2!.hash, index: 0 }] },
      ],
      current: new Set(blocks.map((b) => b.hash)),
      at: "t",
    });
    const { note, links } = markAccepted(n, new Map([[b1!.hash, ["s1", "s2"]]]));
    expect(links).toEqual(new Map([["c1", ["old", "s2"]]]));
    expect(note.blocks.map((b) => b.hash)).toEqual([b2!.hash]);
    expect(note.cardLinks).toEqual([{ card: "c2", question: "", existing: [], proposed: [{ block: b2!.hash, index: 0 }] }]);
  });
  it("InboxStore persists per note and lists pending ones", async () => {
    const storage = new MemoryStorage();
    const s = new InboxStore(storage, () => true);
    const n = { ...emptyInbox("Fächer/X/A.md", "x", null), blocks: [] };
    await s.put(n);
    await s.put({ ...emptyInbox("Fächer/X/B.md", "x", null), blocks: [{ hash: "h", kind: "paragraph", startLine: 0, endLine: 0, text: "t", headingPath: [], stats: [st("Kann x")] }] });
    expect(storage.files.has(inboxPath("Fächer/X/A.md"))).toBe(true);
    expect((await s.list()).map((x) => x.file)).toEqual(["Fächer/X/B.md"]);
    expect(await s.list(true)).toHaveLength(2);
    expect(await s.get("Fächer/X/A.md")).toEqual(n);
    await expect(new InboxStore(storage, () => false).put(n)).rejects.toThrow(/main device/);
  });
});

describe("StatsStore / TopicsStore: stats.json changed on disk", () => {
  const stat = (id: string, text = `Stat ${id}`): AtomicStat => ({ id, anchor: `su-${id}`, file: "a.md", text, kind: "fakt", tier: "core", sourceHash: "h", status: "active", created: "2026-10-25T12:00:00.000Z" });
  const onDisk = async (storage: MemoryStorage) => (await new StatsStore(storage, () => true).load()).stats.map((s) => s.id).sort();

  it("a save merges onto a newer file instead of overwriting it", async () => {
    const storage = new MemoryStorage();
    const tablet = new StatsStore(storage, () => true);
    await tablet.load();
    const laptop = new StatsStore(storage, () => true);
    await laptop.load();
    await laptop.add([stat("aaaaaa"), stat("bbbbbb")]);
    await laptop.linkCard("a.md#1", ["aaaaaa"]);
    await laptop.save();
    await tablet.add([stat("cccccc")]);
    await tablet.linkCard("a.md#1", ["cccccc"]);
    await tablet.save();
    expect(await onDisk(storage)).toEqual(["aaaaaa", "bbbbbb", "cccccc"]);
    expect((await new StatsStore(storage, () => true).load()).cardLinks["a.md#1"]).toEqual(["aaaaaa", "cccccc"]);
  });

  it("a reused stat id is refused, the file on disk stays as it is", async () => {
    const storage = new MemoryStorage();
    const tablet = new StatsStore(storage, () => true);
    await tablet.load();
    const laptop = new StatsStore(storage, () => true);
    await laptop.add([stat("aaaaaa"), stat("bbbbbb")]);
    await laptop.save();
    const before = await storage.readText(STATS_PATH);
    await tablet.add([stat("aaaaaa", "something else")]);
    await expect(tablet.save()).rejects.toBeInstanceOf(StatsConflictError);
    expect(await storage.readText(STATS_PATH)).toBe(before);
  });

  it("refresh picks up a newer file (taken ids included) and keeps unsaved changes", async () => {
    const storage = new MemoryStorage();
    const a = new StatsStore(storage, () => true);
    await a.add([stat("aaaaaa")]);
    await a.save();
    const b = new StatsStore(storage, () => true);
    await b.load();
    expect(await b.refresh()).toBe(false);
    await a.add([stat("bbbbbb")]);
    await a.save();
    await b.update("aaaaaa", { status: "check" });
    expect(await b.refresh()).toBe(true);
    expect([...b.takenIds()].sort()).toEqual(["aaaaaa", "bbbbbb"]);
    expect(b.get("aaaaaa")!.status).toBe("check");
    await b.save();
    expect((await new StatsStore(storage, () => true).load()).stats.find((s) => s.id === "aaaaaa")!.status).toBe("check");
  });

  it("a grouping pass is applied to the current topics.json", async () => {
    const storage = new MemoryStorage();
    const tablet = new TopicsStore(storage, () => true);
    await tablet.load();
    const laptop = new TopicsStore(storage, () => true);
    await laptop.setGroup("bio", "zelle", { aaaaaa: ["Zellkern"] }, "2026-10-25T10:00:00.000Z", false);
    await tablet.setGroup("bio", "genetik", { bbbbbb: ["DNA"] }, "2026-10-25T11:00:00.000Z", false);
    const file = await new TopicsStore(storage, () => true).load();
    expect(Object.keys(file.assignments).sort()).toEqual(["aaaaaa", "bbbbbb"]);
  });
});
