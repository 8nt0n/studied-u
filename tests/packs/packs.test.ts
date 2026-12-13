import { describe, expect, it } from "vitest";
import { fixedClock } from "../../src/core/clock";
import type { Session } from "../../src/core/model/session";
import type { Task } from "../../src/core/model/task";
import {
  examIdOf,
  networkUse,
  packRelPath,
  packTaskId,
  packTitleOf,
  parsePack,
  scanPacks,
  syncPacks,
  type PackContext,
  type PackFileInfo,
  type PackScanHost,
} from "../../src/core/packs";
import { buildPackFocus, packsByExam, planFocus } from "../../src/core/session/extras";
import { planTestPrep } from "../../src/core/session/testprep";
import { MemoryStorage } from "../../src/core/storage/memory";
import { decodeVersioned } from "../../src/core/storage/json";
import { TASK_BANK_SPEC, TaskBank, taskBankPath } from "../../src/core/tasks/bank";
import { selectTasks } from "../../src/core/tasks/select";
import { card, mc, settings, stat } from "../session/helpers";

const FOLDER = "packs/2026-12-03 Bio Klausur";

const mcEntry = (key: string, statIds: string[], level = 1, extra: Record<string, unknown> = {}) => ({
  key,
  type: "mc",
  level,
  statIds,
  estSeconds: 40,
  payload: { question: `Frage ${key}?`, options: ["A", "B", "C"], correct: [0] },
  ...extra,
});

function pack(tasks: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ version: 1, id: "2026-12-03-bio-klausur", title: "Bio Klausur: Zelle", subject: "bio", exam: "Events/2026-12-03 Bio Klausur.md", tasks, ...extra });
}

function ctx(files: Record<string, PackFileInfo> = {}, extra: Partial<PackContext> = {}): PackContext {
  return {
    dataFolder: "Studied.u",
    stats: new Map([
      ["s1", "bio"],
      ["s2", "bio"],
      ["m1", "mathe"],
    ]),
    subjects: new Set(["bio", "mathe"]),
    events: new Set(["2026-12-03 Bio Klausur"]),
    files: new Map(Object.entries({ "pack.json": { size: 100 }, ...files })),
    ...extra,
  };
}

describe("pack helpers", () => {
  it("derives stable ids, exam ids and titles", () => {
    expect(packTaskId("p", "a")).toBe(packTaskId("p", "a"));
    expect(packTaskId("p", "a")).not.toBe(packTaskId("p", "b"));
    expect(packTaskId("p", "a")).toMatch(/^pack-[0-9a-f]{14}$/);
    expect(examIdOf("Events/2026-12-03 Bio Klausur.md")).toBe("2026-12-03 Bio Klausur");
    expect(examIdOf("2026-12-03 Bio Klausur")).toBe("2026-12-03 Bio Klausur");
    expect(packTitleOf(FOLDER)).toBe("Bio Klausur");
  });

  it("only accepts paths inside the pack folder that Remotely Save syncs", () => {
    expect(packRelPath("img/zelle.png")).toBe("img/zelle.png");
    expect(packRelPath("./zelle.png")).toBe("zelle.png");
    for (const bad of ["../x.png", "/abs.png", "https://x.de/a.png", "app://a.png", "_hidden/a.png", ".git/a", "", 3]) expect(packRelPath(bad)).toBeNull();
  });

  it("finds internet use in quizzes", () => {
    expect(networkUse('<img src="https://cdn.x/a.png">')).toMatch(/src/);
    expect(networkUse('<script src="//cdn.x/lib.js"></script>')).toMatch(/src/);
    expect(networkUse("body { background: url('https://x/y.png') }")).toMatch(/url/);
    expect(networkUse("fetch ('/api')")).toMatch(/fetch/);
    expect(networkUse('<img src="data:image/png;base64,AAAA"> <a href="#top">top</a>')).toBeNull();
  });
});

describe("parsePack", () => {
  it("builds pack tasks with stable ids, the exam link and vault paths", () => {
    const text = pack([
      mcEntry("mc-1", ["s1"]),
      { key: "zelle", type: "label", level: 1, statIds: ["s1", "s2"], estSeconds: 90, payload: { image: "img/zelle.png", boxes: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.1, answer: "Kern", statId: "s1" }] } },
      { key: "quiz", type: "html", level: 2, statIds: ["s2"], estSeconds: 120, payload: { file: "quiz.html" } },
    ]);
    const r = parsePack(FOLDER, text, ctx({ "img/zelle.png": { size: 1000 }, "quiz.html": { size: 200, text: "<p>quiz</p><script>parent.postMessage({})</script>" } }));
    expect(r.report).toMatchObject({ id: "2026-12-03-bio-klausur", title: "Bio Klausur: Zelle", subject: "bio", examId: "2026-12-03 Bio Klausur", entries: 3, valid: 3, broken: false, problems: [], warnings: [] });
    const [a, b, c] = r.tasks;
    expect(a).toMatchObject({ id: packTaskId("2026-12-03-bio-klausur", "mc-1"), source: "pack", origin: { file: FOLDER, examId: "2026-12-03 Bio Klausur" }, statIds: ["s1"] });
    expect(b!.type === "label" && b!.payload.image).toBe("Studied.u/packs/2026-12-03 Bio Klausur/img/zelle.png");
    expect(c!.type === "html" && c!.payload.file).toBe("Studied.u/packs/2026-12-03 Bio Klausur/quiz.html");
  });

  it("skips single tasks with a problem and keeps the rest", () => {
    const text = pack([
      mcEntry("ok", ["s1"]),
      mcEntry("ok", ["s2"]),
      mcEntry("ghost", ["s9"]),
      mcEntry("nostats", []),
      mcEntry("slow", ["s1"], 1, { estSeconds: 5000 }),
      mcEntry("badmc", ["s1"], 1, { payload: { question: "q", options: ["a"], correct: [0] } }),
      { key: "pod", type: "podcast", level: 0, statIds: ["s1"], estSeconds: 60, payload: {} },
      { key: "up", type: "label", level: 1, statIds: ["s1"], estSeconds: 60, payload: { image: "../x.png", boxes: [] } },
      { key: "gone", type: "html", level: 1, statIds: ["s1"], estSeconds: 60, payload: { file: "missing.html" } },
      { key: "net", type: "html", level: 1, statIds: ["s1"], estSeconds: 60, payload: { file: "net.html" } },
      { key: "noimg", type: "html", level: 1, statIds: ["s1"], estSeconds: 60, payload: { file: "q/noimg.html" } },
      { key: "outside", type: "html", level: 1, statIds: ["s1"], estSeconds: 60, payload: { file: "outside.html" } },
      { key: "inlinefile", type: "html", level: 1, statIds: ["s1"], estSeconds: 60, payload: { html: '<img src="a.png">' } },
    ]);
    const r = parsePack(
      FOLDER,
      text,
      ctx({
        "net.html": { size: 50, text: '<script src="https://cdn.example/x.js"></script>' },
        "q/noimg.html": { size: 50, text: '<img src="zelle.png"><script type="application/json">{"image": "../ok.png"}</script>' },
        "ok.png": { size: 10 },
        "outside.html": { size: 50, text: '<img src="../../other/x.png">' },
      }),
    );
    expect(r.tasks.map((t) => t.id)).toEqual([packTaskId("2026-12-03-bio-klausur", "ok")]);
    expect(r.report.valid).toBe(1);
    expect(r.report.broken).toBe(false);
    const all = r.report.problems.join("\n");
    for (const re of [/"ok": duplicate key/, /"ghost": unknown stat s9/, /"nostats": no statIds/, /"slow": estSeconds/, /"badmc": mc: /, /"pod": type "podcast"/, /"up": image must be a path inside/, /"gone": file "missing.html" is not in the pack/, /"net": "net.html" uses the internet/, /"noimg": "q\/noimg.html" uses "zelle.png", which is not in the pack folder/, /"outside": "outside.html" uses "..\/..\/other\/x.png" outside the pack folder/, /"inlinefile": the inline quiz uses files \(a.png\)/])
      expect(all).toMatch(re);
  });

  it("warns about a missing exam and stats of another subject, but imports", () => {
    const r = parsePack(FOLDER, pack([mcEntry("a", ["s1", "m1"])], { exam: "2027-01-01 Nope" }), ctx());
    expect(r.tasks).toHaveLength(1);
    expect(r.report.warnings.join("\n")).toMatch(/not in the calendar/);
    expect(r.report.warnings.join("\n")).toMatch(/m1 belongs to another subject/);
  });

  it("marks packs it can't read as broken", () => {
    const broken = (text: string | null, re: RegExp, c = ctx()) => {
      const r = parsePack(FOLDER, text, c);
      expect(r.report.broken).toBe(true);
      expect(r.tasks).toEqual([]);
      expect(r.report.problems.join("\n")).toMatch(re);
    };
    broken(null, /missing/);
    broken("{ nope", /not valid JSON/);
    broken(pack([], { version: 2 }), /version 2/);
    broken(pack([], { id: "Bad Id" }), /slug/);
    broken(pack([], { subject: "chemie" }), /unknown subject/);
    broken(pack({} as unknown as unknown[]), /list/);
    broken(pack([]), /larger than 20 MB/, ctx({ "big.png": { size: 21 * 1024 * 1024 } }));
  });
});

/** Storage with pack files + a size function over it. */
function packHost(storage: MemoryStorage, c: Omit<PackContext, "files"> = ctx()): PackScanHost {
  return { storage, size: async (p) => storage.files.get(p)?.length ?? -1, context: c };
}

describe("scanPacks + syncPacks", () => {
  const clock = fixedClock("2026-11-27T10:00:00Z");

  it("imports, updates, retires deleted tasks and keeps broken packs", async () => {
    const storage = new MemoryStorage({ [`${FOLDER}/pack.json`]: pack([mcEntry("a", ["s1"]), mcEntry("b", ["s2"])]) });
    const bank = new TaskBank(storage, "tablet", clock);
    const host = packHost(storage);
    const idA = packTaskId("2026-12-03-bio-klausur", "a");
    const idB = packTaskId("2026-12-03-bio-klausur", "b");

    let res = await syncPacks(bank, await scanPacks(host));
    expect(res.subjects.bio).toEqual({ added: 2, updated: 0, unchanged: 0, retired: 0 });
    expect((await bank.load("bio")).tasks.map((t) => t.id).sort()).toEqual([idA, idB].sort());

    res = await syncPacks(bank, await scanPacks(host));
    expect(res.subjects.bio).toEqual({ added: 0, updated: 0, unchanged: 2, retired: 0 });

    // Edited pack: a changed, b removed.
    clock.advance(60_000);
    await storage.writeText(`${FOLDER}/pack.json`, pack([mcEntry("a", ["s1"], 2)]));
    res = await syncPacks(bank, await scanPacks(host));
    expect(res.subjects.bio).toEqual({ added: 0, updated: 1, unchanged: 0, retired: 1 });
    expect((await bank.load("bio")).tasks.map((t) => [t.id, t.level])).toEqual([[idA, 2]]);

    // Half-synced (unreadable) pack.json: nothing changes.
    await storage.writeText(`${FOLDER}/pack.json`, '{"version": 1, "id": "2026-12-');
    res = await syncPacks(bank, await scanPacks(host));
    expect(res.packs[0]!.broken).toBe(true);
    expect((await bank.load("bio")).tasks.map((t) => t.id)).toEqual([idA]);

    // b comes back: the retired copy is replaced.
    clock.advance(60_000);
    await storage.writeText(`${FOLDER}/pack.json`, pack([mcEntry("a", ["s1"], 2), mcEntry("b", ["s2"])]));
    res = await syncPacks(bank, await scanPacks(host));
    expect(res.subjects.bio).toMatchObject({ added: 1, retired: 0 });
    expect((await bank.load("bio")).tasks.map((t) => t.id).sort()).toEqual([idA, idB].sort());

    // Folder deleted: all its tasks are retired, other tasks stay.
    await bank.upsert("bio", [card("c-1", ["s1"])]);
    clock.advance(60_000);
    storage.files.delete(`${FOLDER}/pack.json`);
    storage.folders.delete(FOLDER);
    res = await syncPacks(bank, await scanPacks(host));
    expect(res.subjects.bio).toMatchObject({ retired: 2 });
    expect((await bank.load("bio")).tasks.map((t) => t.id)).toEqual(["c-1"]);
    const own = decodeVersioned(storage.files.get(taskBankPath("bio", "tablet"))!, TASK_BANK_SPEC).data;
    expect(own.tasks.filter((t) => t.retired).length).toBe(2);
  });

  it("moves tasks when the pack's subject changes", async () => {
    const storage = new MemoryStorage({ [`${FOLDER}/pack.json`]: pack([mcEntry("a", ["s1"])]) });
    const bank = new TaskBank(storage, "tablet", clock);
    await syncPacks(bank, await scanPacks(packHost(storage)));
    await storage.writeText(`${FOLDER}/pack.json`, pack([mcEntry("a", ["m1"])], { subject: "mathe" }));
    const res = await syncPacks(bank, await scanPacks(packHost(storage)));
    expect(res.subjects).toMatchObject({ bio: { retired: 1 }, mathe: { added: 1 } });
    expect((await bank.load("bio")).tasks).toEqual([]);
    expect((await bank.load("mathe")).tasks).toHaveLength(1);
  });

  it("refuses a copied pack with the same id", async () => {
    const storage = new MemoryStorage({
      [`${FOLDER}/pack.json`]: pack([mcEntry("a", ["s1"])]),
      ["packs/2026-12-04 Copy/pack.json"]: pack([mcEntry("a", ["s1"])]),
      ["packs/_drafts/pack.json"]: pack([mcEntry("a", ["s1"])], { id: "drafts" }),
    });
    const packs = await scanPacks(packHost(storage));
    expect(packs.map((p) => p.report.folder)).toEqual(["packs/2026-12-03 Bio Klausur", "packs/2026-12-04 Copy"]);
    expect(packs[1]!.report.problems.join()).toMatch(/same id/);
    expect(packs[1]!.tasks).toEqual([]);
  });

  it("checks quiz files below the pack folder", async () => {
    const storage = new MemoryStorage({
      [`${FOLDER}/pack.json`]: pack([{ key: "q", type: "html", level: 1, statIds: ["s1"], estSeconds: 60, payload: { file: "quiz/index.html" } }]),
      [`${FOLDER}/quiz/index.html`]: "<p>ok</p>",
    });
    const [p] = await scanPacks(packHost(storage));
    expect(p!.report.problems).toEqual([]);
    expect(p!.tasks[0]!.type === "html" && p!.tasks[0]!.payload.file).toBe(`Studied.u/${FOLDER}/quiz/index.html`);
  });

  it("serializes concurrent bank writes (imports and AI jobs run at once)", async () => {
    const storage = new MemoryStorage();
    const a = new TaskBank(storage, "tablet", clock);
    const b = new TaskBank(storage, "tablet", clock);
    await Promise.all([a.upsert("bio", [card("x", ["s1"])]), b.upsert("bio", [card("y", ["s1"])]), a.upsert("bio", [card("z", ["s2"])])]);
    expect((await a.load("bio")).tasks.map((t) => t.id)).toEqual(["x", "y", "z"]);
  });
});

const packTask = (id: string, statIds: string[], level: 0 | 1 | 2, folder = FOLDER, examId = "2026-11-02 Informatik Systeme Test", est = 60): Task => ({
  ...mc(id, statIds, est, level),
  source: "pack",
  origin: { file: folder, examId },
});

describe("pack tasks in sessions", () => {
  const now = new Date("2026-10-31T08:00:00Z");

  it("selectTasks takes preferred tasks first, within the levels a stat may use", () => {
    const tasks = [card("c1", ["s1"], 30, 1), packTask("p0", ["s1"], 0), packTask("p2", ["s1"], 2)];
    const due = [{ id: "s1", mastery: 0.5 }]; // wants level 1, may fall back to 0
    expect(selectTasks(due, tasks, { now }).picks[0]!.task.id).toBe("c1");
    const sel = selectTasks(due, tasks, { now, prefer: (t) => t.source === "pack" });
    expect(sel.picks[0]!.task.id).toBe("p0");
    expect(sel.generate).toEqual([{ statId: "s1", level: 1 }]);
  });

  it("Test-Prep prefers the exam's pack tasks, not other packs", () => {
    const stats = [stat("n1", "info", null), stat("o1", "info", 0.95, { mastery: 0.8 })];
    const base = [mc("m0-n1", ["n1"], 20, 0), mc("m0-o1", ["o1"], 20, 0), mc("m2-o1", ["o1"], 20, 2)];
    const input = (extra: Task[]) =>
      planTestPrep({
        day: "2026-10-31",
        exam: { id: "2026-11-02 Informatik Systeme Test", date: "2026-11-02", subject: "info", scope: ["n1", "o1"] },
        stats,
        tasks: { info: [...base, ...extra] },
        settings,
        subjectName: "Informatik",
      });
    const without = input([]).plan!.items.map((it) => it.task);
    expect(without).toContain("m2-o1");
    const own = input([packTask("p2-o1", ["o1"], 2, FOLDER, undefined, 20), packTask("p0-n1", ["n1"], 0, FOLDER, undefined, 20)]).plan!.items.map((it) => it.task);
    expect(own).toContain("p2-o1");
    expect(own).toContain("p0-n1");
    expect(own).not.toContain("m2-o1");
    // Another exam's pack task at level 1 would win at once if it were preferred.
    const other = input([packTask("q1-o1", ["o1"], 1, "packs/other", "2026-12-24 Other", 20)]).plan!.items.map((it) => it.task);
    expect(other).toContain("m2-o1");
  });

  it("a pack Focus uses only that pack's tasks, climbing by level", () => {
    const stats = [stat("s1", "bio", 0.9), stat("s2", "bio", 0.3), stat("s3", "bio", null)];
    const tasks = [
      packTask("p-s1-2", ["s1"], 2),
      packTask("p-s2-1", ["s2"], 1),
      packTask("p-s3-1", ["s3"], 1),
      packTask("p-s1-0", ["s1"], 0),
      packTask("x-s2-0", ["s2"], 0, "packs/other"),
      card("c-s2", ["s2"], 30, 0),
      { ...packTask("lesson", ["s2"], 0), type: "explain", payload: { title: "t", markdown: "lesson text" } } as Task,
    ];
    const session = buildPackFocus({ folder: FOLDER, title: "Bio Klausur", tasks, today: "2026-10-31", now });
    expect(session).toMatchObject({ kind: "focus", pack: FOLDER, scheduledFor: "2026-10-31", title: "Bio Klausur" });
    expect(session.statIds).toEqual(["s1", "s2", "s3"]);
    const plan = planFocus({ session, day: "2026-10-31", stats, tasks, now, lastShown: new Map([["p-s1-0", now.getTime() - 3600_000]]) });
    // Shown an hour ago → last; level 1 before 2; within a level the weakest stat (never practised = first).
    expect(plan.items.map((it) => it.task)).toEqual(["p-s3-1", "p-s2-1", "p-s1-2", "p-s1-0"]);
    expect(plan.id).toBe(`${session.id}--2026-10-31`);
  });

  it("counts the practisable pack tasks per exam and pack (no lessons, no flagged tasks)", () => {
    const exam = "2026-12-03 Bio Klausur";
    const tasks = [
      packTask("a", ["s1"], 0, FOLDER, exam),
      packTask("b", ["s2"], 1, FOLDER, exam),
      packTask("flagged", ["s2"], 1, FOLDER, exam),
      packTask("other-pack", ["s3"], 1, "packs/2026-12-03 Bio 2", exam),
      packTask("other-exam", ["s3"], 1, "packs/x", "2026-12-10 Mathe"),
      { ...packTask("lesson", ["s2"], 0, FOLDER, exam), type: "explain", payload: { title: "t", markdown: "lesson text" } } as Task,
      { ...packTask("no-stats", [], 0, FOLDER, exam) },
      { ...card("c", ["s1"]), origin: { examId: exam } },
    ];
    const byExam = packsByExam(tasks, new Set(["flagged"]));
    expect([...byExam.keys()].sort()).toEqual(["2026-12-03 Bio Klausur", "2026-12-10 Mathe"]);
    expect(Object.fromEntries(byExam.get(exam)!)).toEqual({ [FOLDER]: 2, "packs/2026-12-03 Bio 2": 1 });
  });

  it("a pack Focus without imported tasks can't be created", () => {
    expect(() => buildPackFocus({ folder: FOLDER, title: "x", tasks: [card("c", ["s1"])], today: "2026-10-31", now })).toThrow(/no tasks/);
  });

  it("keeps the 30-minute budget of a pack run", () => {
    const tasks = Array.from({ length: 12 }, (_, i) => packTask(`p${String(i).padStart(2, "0")}`, ["s1"], 1, FOLDER, "x", 300));
    const session: Session = { id: "focus-x", kind: "focus", created: now.toISOString(), scheduledFor: "2026-10-31", statIds: ["s1"], pack: FOLDER };
    const plan = planFocus({ session, day: "2026-10-31", stats: [stat("s1", "bio", 0.5)], tasks, now });
    expect(plan.items.reduce((a, it) => a + it.estSeconds, 0)).toBeLessThanOrEqual(30 * 60);
    expect(plan.items.length).toBe(5);
  });
});
