import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fixedClock } from "../../src/core/clock";
import { importCards } from "../../src/core/import/cards";
import type { DeviceLogEvent } from "../../src/core/model/log";
import type { Task } from "../../src/core/model/task";
import { MemoryStorage } from "../../src/core/storage/memory";
import { flaggedTasks, lastShown, meanAnswerSeconds, mergeBankFiles, TaskBank, taskBankPath } from "../../src/core/tasks/bank";
import { importedTasks, syncImportedTasks } from "../../src/core/tasks/imported";
import { validatePayload, validateTask } from "../../src/core/tasks/validate";

const mc = (id: string, extra: Partial<Task> = {}): Task => ({ id, type: "mc", statIds: ["s1"], level: 0, estSeconds: 20, source: "ai", payload: { question: "Was?", options: ["A", "B", "C"], correct: [0] }, ...extra }) as Task;

describe("validation", () => {
  it("accepts good payloads of every type", () => {
    expect(validatePayload("mc", { question: "q", options: ["a", "b"], correct: [1] })).toEqual([]);
    expect(validatePayload("cloze", { text: "Ein {{0}} ist {{1}}.", gaps: [{ answer: "Hund" }, { answer: "Tier" }] })).toEqual([]);
    expect(validatePayload("match", { pairs: [{ left: "a", right: "1" }, { left: "b", right: "2" }] })).toEqual([]);
    expect(validatePayload("order", { prompt: "p", steps: ["a", "b", "c"] })).toEqual([]);
    expect(validatePayload("numeric", { question: "q", answers: [2, -3], set: true, tolerance: 0 })).toEqual([]);
    expect(validatePayload("short", { question: "q", rubric: ["a"], modelAnswer: "m" })).toEqual([]);
    expect(validatePayload("label", { image: "x.png", boxes: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2, answer: "A" }], choices: ["A", "B"] })).toEqual([]);
    expect(validatePayload("explain", { title: "t", markdown: "x".repeat(40) })).toEqual([]);
    expect(validatePayload("html", { file: "q.html" })).toEqual([]);
    expect(validatePayload("flashcard", { front: "f", back: "b" })).toEqual([]);
  });
  it("rejects broken payloads", () => {
    const bad = (type: Parameters<typeof validatePayload>[0], p: unknown, re: RegExp) => expect(validatePayload(type, p).join("\n")).toMatch(re);
    bad("mc", { question: "q", options: ["a", "A "], correct: [0] }, /duplicate option/);
    bad("mc", { question: "q", options: ["a", "b"], correct: [2] }, /out of range/);
    bad("mc", { question: "q", options: ["a", "b"], correct: [0, 1] }, /every option/);
    bad("mc", { question: "q", options: ["a"], correct: [0] }, /fewer than 2/);
    bad("cloze", { text: "Ein {{0}}.", gaps: [{ answer: "Hund" }, { answer: "Tier" }] }, /\{\{1\}\} missing/);
    bad("cloze", { text: "{{0}} {{0}}", gaps: [{ answer: "x" }] }, /appears 2 times/);
    bad("cloze", { text: "{{0}} {{1}}", gaps: [{ answer: "x" }] }, /no gap/);
    bad("cloze", { text: "Der Hund ist ein {{0}}.", gaps: [{ answer: "Hund" }] }, /is in the text/);
    bad("order", { prompt: "p", steps: ["a", "b"] }, /fewer than 3/);
    bad("order", { prompt: "p", steps: ["a", "b", "a"] }, /duplicate step/);
    bad("numeric", { question: "q", answers: [1], tolerance: -1 }, />= 0/);
    bad("numeric", { question: "q", answers: [1, 2] }, /set: true/);
    bad("match", { pairs: [{ left: "a", right: "1" }, { left: "a", right: "2" }] }, /duplicate left/);
    bad("label", { image: "x", boxes: [{ x: 0.9, y: 0, w: 0.2, h: 0.1, answer: "A" }] }, /leaves the image/);
    bad("label", { image: "x", boxes: [{ x: 0, y: 0, w: 0.2, h: 0.1, answer: "A" }], choices: ["B"] }, /word bank/);
    bad("html", { html: "<p>", file: "x.html" }, /exactly one/);
    expect(validateTask({ ...mc("x"), level: 3 })).toContain("level must be 0, 1 or 2");
    expect(validateTask({ id: "x", type: "nope" })[0]).toMatch(/unknown type/);
  });
});

describe("TaskBank", () => {
  it("merges device files by id, newest copy wins, invalid tasks are skipped", () => {
    const m = mergeBankFiles([
      { device: "tab", tasks: [mc("a", { updated: "2026-10-02T00:00:00.000Z" }), mc("b")] },
      { device: "lap", tasks: [mc("a", { created: "2026-10-01T00:00:00.000Z", level: 2 }), { id: "bad", type: "mc" }] },
    ]);
    expect(m.tasks.map((t) => t.id)).toEqual(["a", "b"]);
    expect(m.tasks[0]!.level).toBe(0);
    expect(m.invalid).toEqual([expect.objectContaining({ device: "lap", id: "bad" })]);
  });

  it("each device writes only its own file; re-upserting the same content writes nothing", async () => {
    const storage = new MemoryStorage();
    const clock = fixedClock("2026-10-25T10:00:00Z");
    const lap = new TaskBank(storage, "lap", clock);
    const tab = new TaskBank(storage, "tab", clock);
    expect(await lap.upsert("info", [mc("a"), mc("a"), mc("b")])).toMatchObject({ added: ["a", "b"], updated: [], unchanged: 0 });
    expect(await tab.upsert("info", [mc("a"), mc("c")])).toMatchObject({ added: ["c"], unchanged: 1 });
    expect(storage.files.has(taskBankPath("info", "lap"))).toBe(true);
    expect(JSON.parse(storage.files.get(taskBankPath("info", "tab"))!).data.tasks.map((t: Task) => t.id)).toEqual(["c"]);
    clock.advance(60_000);
    const changed = mc("a", { level: 1 });
    expect(await tab.upsert("info", [changed])).toMatchObject({ updated: ["a"] });
    const merged = await lap.load("info");
    expect(merged.tasks.map((t) => `${t.id}:${t.level}`)).toEqual(["a:1", "b:0", "c:0"]);
    expect(merged.tasks[0]!.created).toBe("2026-10-25T10:00:00.000Z");
    expect(merged.tasks[0]!.updated).toBe("2026-10-25T10:01:00.000Z");
    expect(await lap.subjects()).toEqual(["info"]);
    const before = storage.files.get(taskBankPath("info", "lap"));
    await lap.upsert("info", [mc("b")]);
    expect(storage.files.get(taskBankPath("info", "lap"))).toBe(before);
    expect((await lap.upsert("info", [{ ...mc("z"), estSeconds: 0 }])).invalid).toHaveLength(1);
  });

  it("reads flags, last shown times and answer times from the log", () => {
    const ev = (e: object) => ({ device: "lap", ...e }) as DeviceLogEvent;
    const events = [
      ev({ ev: "answer", t: "2026-10-01T10:00:00Z", session: "s", task: "a", ratings: {}, score: 1, ms: 10_000, extended: false }),
      ev({ ev: "answer", t: "2026-10-03T10:00:00Z", session: "s", task: "a", ratings: {}, score: 1, ms: 20_000, extended: false }),
      ev({ ev: "skip", t: "2026-10-04T10:00:00Z", session: "s", task: "b", statIds: [], ms: 1 }),
      ev({ ev: "flag_task", t: "2026-10-05T10:00:00Z", task: "b", reason: "wrong" }),
    ];
    expect(lastShown(events).get("a")).toBe(Date.parse("2026-10-03T10:00:00Z"));
    expect(lastShown(events).get("b")).toBe(Date.parse("2026-10-04T10:00:00Z"));
    expect(flaggedTasks(events).get("b")?.reason).toBe("wrong");
    expect(meanAnswerSeconds(events).get("a")).toBe(15);
  });
});

describe("imported tasks", () => {
  const file = "Fächer/Info/Wasserfall.md";
  const cards = importCards(file, readFileSync(new URL("../fixtures/cards/wasserfallmodell.md", import.meta.url), "utf8")).filter((c) => !c.quizEmbed);
  const quiz = { path: "Fächer/Info/quizzes/Spiralmodell/index.html", html: readFileSync(new URL("../fixtures/quizzes/Spiralmodell/index.html", import.meta.url), "utf8") };

  it("materializes cards and quizzes with linked stats and stable ids; re-import doesn't duplicate", async () => {
    expect(cards.length).toBeGreaterThan(0);
    const links = { [cards[0]!.key]: ["s1", "s2", "s1"] };
    const src = { cards, quizzes: [quiz], cardLinks: links, subjectOf: (p: string) => (p.startsWith("Fächer/Info") ? "info" : null) };
    const tasks = importedTasks(src).get("info")!;
    expect(tasks.find((t) => t.origin?.cardKey === cards[0]!.key)!.statIds).toEqual(["s1", "s2"]);
    expect(tasks.filter((t) => t.type === "label")).toHaveLength(1);
    const storage = new MemoryStorage();
    const bank = new TaskBank(storage, "lap", fixedClock("2026-10-25T10:00:00Z"));
    const first = (await syncImportedTasks(bank, src)).get("info")!;
    expect(first.added.length).toBe(tasks.length);
    expect(first.invalid).toEqual([]);
    const again = (await syncImportedTasks(new TaskBank(storage, "tab"), src)).get("info")!;
    expect(again).toMatchObject({ added: [], updated: [], unchanged: tasks.length });
    expect(storage.files.has(taskBankPath("info", "tab"))).toBe(false);
    // A new link updates the task in place.
    const relinked = (await syncImportedTasks(bank, { ...src, cardLinks: { ...links, [cards[1]!.key]: ["s3"] } })).get("info")!;
    expect(relinked.updated).toEqual([tasks.find((t) => t.origin?.cardKey === cards[1]!.key)!.id]);
    expect((await bank.load("info")).tasks).toHaveLength(tasks.length);
  });
});
